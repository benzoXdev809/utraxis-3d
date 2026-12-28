//! New versions of the app. The page asks if there is one, and asks to install
//! it once the person agreed. The addresses and the key that signs the releases
//! are in the configuration: a copy built without them never looks.

use std::{sync::Mutex, time::Duration};

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// Set for the app that starts right after an update: the arguments it is given
/// are those of the app that was closed, whose file is already in the project
pub const UPDATED: &str = "UTRAXIS_3D_UPDATED";

/// How long the list of releases may take
const PATIENCE: Duration = Duration::from_secs(15);

/// The last update found, until it is installed
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Release {
    version: String,
    notes: String,
}

/// The release that is newer than this app, if any
#[tauri::command]
pub async fn look_for_update(
    app: AppHandle,
    found: State<'_, Found>,
) -> Result<Option<Release>, String> {
    let updater = app
        .updater_builder()
        .timeout(PATIENCE)
        // Started again without its arguments: see `UPDATED`
        .restart_after_install(false)
        .installer_arg("/R")
        .build();
    let updater = match updater {
        Err(Error::EmptyEndpoints) => return Err("This copy of the app does not look for updates.".into()),
        other => other.map_err(|e| e.to_string())?,
    };
    let update = updater
        .check()
        .await
        .map_err(|_| "The list of versions could not be read. Is the computer online?")?;
    let release = update.as_ref().map(|update| Release {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
    });
    *found.0.lock().map_err(|e| e.to_string())? = update;
    Ok(release)
}

/// Download the update that was found, check its signature, install it and start
/// again. Only comes back when that failed
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    found: State<'_, Found>,
    progress: Channel<u8>,
) -> Result<(), String> {
    let update = found.0.lock().map_err(|e| e.to_string())?.clone();
    let update = update.ok_or("There is no update to install.")?;
    let mut received = 0;
    let mut last = 0;
    let package = update
        .download(
            |length, total| {
                received += length as u64;
                let percent = total.map_or(0, |total| (received * 100 / total.max(1)).min(100) as u8);
                if percent != last {
                    last = percent;
                    let _ = progress.send(percent);
                }
            },
            || {},
        )
        .await
        .map_err(|e| match e {
            Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => {
                "The update was refused: it is not signed by the author of the app.".to_string()
            }
            _ => "The update could not be downloaded.".to_string(),
        })?;
    // On Windows, the installer closes the app and starts the new one
    update
        .install(package)
        .map_err(|_| "The update could not be installed.")?;
    std::env::set_var(UPDATED, "1");
    app.restart()
}
