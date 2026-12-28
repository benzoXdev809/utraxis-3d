//! Desktop shell around the Utraxis 3D editor. The editor does all the work; Rust
//! only opens the window, reads the files the system asks to open, writes
//! exports to disk and installs new versions.

mod updates;

use std::{
    path::{Component, Path, PathBuf},
    sync::Mutex,
};

use percent_encoding::percent_decode_str;
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Emitter, Manager, State,
};
use tauri_plugin_dialog::DialogExt;

/// What the editor can open. The installer offers the app for these in "Open with"
const OPENABLE: &[&str] = &[
    "svg", "svgz", "png", "jpg", "jpeg", "jfif", "webp", "gif", "avif", "bmp", "ico", "tif", "tiff",
    "tga", "glb", "gltf", "stl", "obj", "ply", "3mf", "fbx", "dae", "3ds", "usdz", "amf", "wrl",
    "vrml", "vox", "step", "stp", "iges", "igs", "brep", "zip",
];

/// What a model may point to: materials, geometry data and textures
const COMPANIONS: &[&str] = &[
    "mtl", "bin", "png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff", "tga", "ktx2",
];

/// The editor refuses bigger models, so bigger files are not even read
const MAX_OPEN_BYTES: u64 = 150 * 1024 * 1024;

/// Files asked for on a command line, until the page takes them
#[derive(Default)]
struct Opened(Mutex<Vec<PathBuf>>);

fn extension(path: &Path) -> String {
    path.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// A file named by a model. Only plain paths below the model's folder are
/// followed: the model is not trusted
fn beside(folder: &Path, name: &str) -> Option<PathBuf> {
    let relative = Path::new(name.trim());
    let plain = relative
        .components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir));
    let path = folder.join(relative);
    (plain && COMPANIONS.contains(&extension(&path).as_str()) && path.is_file()).then_some(path)
}

/// The file at the end of a line such as `map_Kd -s 2 2 2 wood.png`: all of it
/// when that is a file, since names can hold spaces, else its last word
fn named(folder: &Path, rest: &str) -> Option<PathBuf> {
    beside(folder, rest).or_else(|| beside(folder, rest.split_whitespace().last()?))
}

/// The files an OBJ or a glTF model keeps beside it
fn companions(model: &Path) -> Vec<PathBuf> {
    let folder = model.parent().unwrap_or(Path::new(""));
    let text = |path: &Path| match std::fs::metadata(path) {
        Ok(file) if file.len() <= MAX_OPEN_BYTES => std::fs::read(path)
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
            .unwrap_or_default(),
        _ => String::new(),
    };
    let mut found = Vec::new();
    match extension(model).as_str() {
        "obj" => {
            let mut materials: Vec<PathBuf> = text(model)
                .lines()
                .filter_map(|line| named(folder, line.trim().strip_prefix("mtllib ")?))
                .collect();
            if materials.is_empty() {
                let same_name = model.with_extension("mtl");
                materials.extend(same_name.is_file().then_some(same_name));
            }
            for material in &materials {
                found.extend(text(material).lines().filter_map(|line| {
                    let (key, rest) = line.trim().split_once(char::is_whitespace)?;
                    (key.starts_with("map_") || key == "bump")
                        .then(|| named(folder, rest))
                        .flatten()
                }));
            }
            found.extend(materials);
        }
        "gltf" => {
            let json: serde_json::Value = serde_json::from_str(&text(model)).unwrap_or_default();
            for list in ["buffers", "images"] {
                for item in json[list].as_array().into_iter().flatten() {
                    let uri = item["uri"].as_str().unwrap_or_default();
                    found.extend(beside(folder, &percent_decode_str(uri).decode_utf8_lossy()));
                }
            }
        }
        _ => {}
    }
    found.sort();
    found.dedup();
    found
}

/// The first file to open among the arguments of a launch, followed by the files
/// that some models keep beside them
fn requested_files(args: &[String], folder: &Path) -> Vec<PathBuf> {
    let found = args
        .iter()
        .skip(1)
        .map(|argument| folder.join(argument))
        .find(|path| OPENABLE.contains(&extension(path).as_str()) && path.is_file());
    let Some(file) = found else {
        return Vec::new();
    };
    let mut files = vec![file];
    files.extend(companions(&files[0]));
    files
}

/// Files in one block for the page: their count, then for each the name and the
/// content, both after their length. Numbers take 4 bytes, little-endian
fn pack(files: &[PathBuf]) -> Result<Vec<u8>, String> {
    let mut packed = (files.len() as u32).to_le_bytes().to_vec();
    let mut total = 0;
    for path in files {
        let name = path.file_name().ok_or("Not a file")?.to_string_lossy();
        total += std::fs::metadata(path).map_err(|e| e.to_string())?.len();
        if total > MAX_OPEN_BYTES {
            return Err("This file is too big. The limit is 150 MB.".into());
        }
        let data = std::fs::read(path).map_err(|e| e.to_string())?;
        for block in [name.as_bytes(), &data] {
            packed.extend((block.len() as u32).to_le_bytes());
            packed.extend_from_slice(block);
        }
    }
    Ok(packed)
}

/// The files asked for since the last call. They only come from command lines:
/// the page cannot name a path
#[tauri::command]
async fn take_opened_files(opened: State<'_, Opened>) -> Result<Response, String> {
    let files = std::mem::take(&mut *opened.0.lock().map_err(|e| e.to_string())?);
    pack(&files).map(Response::new)
}

/// Keep the last part of a name sent by the page, without characters that
/// file systems refuse.
fn safe_filename(encoded: &str) -> String {
    let decoded = percent_decode_str(encoded).decode_utf8_lossy();
    let name = decoded.rsplit(['/', '\\']).next().unwrap_or_default();
    let clean: String = name
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .collect();
    let clean = clean.trim_matches(['.', ' ']);
    if clean.is_empty() {
        "utraxis-3d-export".into()
    } else {
        clean.into()
    }
}

/// Ask where to save an export, then write it. Returns false when cancelled.
/// The path always comes from the system dialog, never from the page.
#[tauri::command]
async fn save_file(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Expected binary data".into());
    };
    let name = request
        .headers()
        .get("x-filename")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let name = safe_filename(name);

    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(extension) = Path::new(&name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(extension.to_uppercase(), &[extension]);
    }
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let Some(target) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let path = target.into_path().map_err(|e| e.to_string())?;
    std::fs::write(path, data).map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn run() {
    let args: Vec<String> = std::env::args_os()
        .map(|argument| argument.to_string_lossy().into_owned())
        .collect();
    let folder = std::env::current_dir().unwrap_or_default();
    let opened = if std::env::var_os(updates::UPDATED).is_some() {
        Vec::new()
    } else {
        requested_files(&args, &folder)
    };

    tauri::Builder::default()
        .manage(Opened(Mutex::new(opened)))
        .manage(updates::Found::default())
        // Two windows would overwrite each other's autosave: show the first one,
        // and give it the file the second launch was for
        .plugin(tauri_plugin_single_instance::init(|app, args, folder| {
            let files = requested_files(&args, Path::new(&folder));
            if !files.is_empty() {
                if let Ok(mut opened) = app.state::<Opened>().0.lock() {
                    *opened = files;
                }
                let _ = app.emit("open-file", ());
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            save_file,
            take_opened_files,
            updates::look_for_update,
            updates::install_update
        ])
        .run(tauri::generate_context!())
        .expect("the Utraxis 3D window could not be opened");
}

#[cfg(test)]
mod tests {
    use super::{pack, requested_files, safe_filename};

    fn scratch(name: &str) -> std::path::PathBuf {
        let folder = std::env::temp_dir().join(format!("utraxis-3d-{name}-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("model/tex")).unwrap();
        folder
    }

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|a| a.to_string()).collect()
    }

    #[test]
    fn reads_the_files_of_a_launch() {
        let folder = scratch("launch");
        std::fs::write(folder.join("Cube.STL"), b"v").unwrap();
        std::fs::write(folder.join("run.exe"), b"x").unwrap();

        // Never the program itself, a flag, another kind of file or a missing one
        assert!(requested_files(&args(&["Cube.STL"]), &folder).is_empty());
        assert!(requested_files(&args(&["app", "--flag", "run.exe", "gone.stl"]), &folder).is_empty());

        let files = requested_files(&args(&["app", "--flag", "Cube.STL"]), &folder);
        assert_eq!(files, [folder.join("Cube.STL")]);

        let mut expected = 1u32.to_le_bytes().to_vec();
        expected.extend(8u32.to_le_bytes());
        expected.extend_from_slice(b"Cube.STL");
        expected.extend(1u32.to_le_bytes());
        expected.extend_from_slice(b"v");
        assert_eq!(pack(&files).unwrap(), expected);
        assert_eq!(pack(&[]).unwrap(), 0u32.to_le_bytes());
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn brings_the_files_a_model_points_to_and_nothing_outside() {
        let folder = scratch("companions");
        let model = folder.join("model");
        for name in ["tex/wood a.png", "flat.png", "data.bin", "notes.txt"] {
            std::fs::write(model.join(name), b"1").unwrap();
        }
        std::fs::write(folder.join("secret.png"), b"1").unwrap();
        std::fs::write(model.join("a.obj"), "mtllib my materials.mtl\nv 0 0 0\n").unwrap();
        std::fs::write(
            model.join("my materials.mtl"),
            "map_Kd -s 1 1 1 flat.png\nmap_Ks tex/wood a.png\nmap_Ka ../secret.png\nbump notes.txt\n",
        )
        .unwrap();
        std::fs::write(
            model.join("b.gltf"),
            r#"{"buffers":[{"uri":"data.bin"}],"images":[{"uri":"tex/wood%20a.png"},{"uri":"../secret.png"},{"uri":"data:image/png;base64,AA"}]}"#,
        )
        .unwrap();

        let names = |file: &str| {
            requested_files(&args(&["app", file]), &model)
                .iter()
                .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(names("a.obj"), ["a.obj", "flat.png", "my materials.mtl", "wood a.png"]);
        assert_eq!(names("b.gltf"), ["b.gltf", "data.bin", "wood a.png"]);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn keeps_normal_names() {
        assert_eq!(safe_filename("logo.stl"), "logo.stl");
        assert_eq!(safe_filename("%C3%A9t%C3%A9%203D.glb"), "été 3D.glb");
    }

    #[test]
    fn strips_folders_and_forbidden_characters() {
        assert_eq!(safe_filename("..%2F..%2Fevil.exe"), "evil.exe");
        assert_eq!(safe_filename("C%3A%5CWindows%5Ca.stl"), "a.stl");
        assert_eq!(safe_filename("a%3Cb%3E%3F%0A.obj"), "ab.obj");
        assert_eq!(safe_filename("..."), "utraxis-3d-export");
        assert_eq!(safe_filename(""), "utraxis-3d-export");
    }
}
