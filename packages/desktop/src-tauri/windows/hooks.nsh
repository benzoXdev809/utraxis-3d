; Adds Utraxis 3D to the "Open with" menu of the files it reads. It never becomes
; their default app: the user's slicer or picture viewer stays in charge.
; The list is the one of OPENABLE in src/lib.rs, without ZIP.

!define UTRAXIS_PROGID "Utraxis3D.File"

!macro UTRAXIS_FOR_EACH_EXTENSION ACTION
  !insertmacro ${ACTION} "svg"
  !insertmacro ${ACTION} "svgz"
  !insertmacro ${ACTION} "png"
  !insertmacro ${ACTION} "jpg"
  !insertmacro ${ACTION} "jpeg"
  !insertmacro ${ACTION} "jfif"
  !insertmacro ${ACTION} "webp"
  !insertmacro ${ACTION} "gif"
  !insertmacro ${ACTION} "avif"
  !insertmacro ${ACTION} "bmp"
  !insertmacro ${ACTION} "ico"
  !insertmacro ${ACTION} "tif"
  !insertmacro ${ACTION} "tiff"
  !insertmacro ${ACTION} "tga"
  !insertmacro ${ACTION} "glb"
  !insertmacro ${ACTION} "gltf"
  !insertmacro ${ACTION} "stl"
  !insertmacro ${ACTION} "obj"
  !insertmacro ${ACTION} "ply"
  !insertmacro ${ACTION} "3mf"
  !insertmacro ${ACTION} "fbx"
  !insertmacro ${ACTION} "dae"
  !insertmacro ${ACTION} "3ds"
  !insertmacro ${ACTION} "usdz"
  !insertmacro ${ACTION} "amf"
  !insertmacro ${ACTION} "wrl"
  !insertmacro ${ACTION} "vrml"
  !insertmacro ${ACTION} "vox"
  !insertmacro ${ACTION} "step"
  !insertmacro ${ACTION} "stp"
  !insertmacro ${ACTION} "iges"
  !insertmacro ${ACTION} "igs"
  !insertmacro ${ACTION} "brep"
!macroend

!macro UTRAXIS_ADD_OPEN_WITH EXTENSION
  WriteRegStr SHCTX "Software\Classes\.${EXTENSION}\OpenWithProgids" "${UTRAXIS_PROGID}" ""
!macroend

!macro UTRAXIS_REMOVE_OPEN_WITH EXTENSION
  DeleteRegValue SHCTX "Software\Classes\.${EXTENSION}\OpenWithProgids" "${UTRAXIS_PROGID}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\${UTRAXIS_PROGID}" "" "${PRODUCTNAME} file"
  WriteRegStr SHCTX "Software\Classes\${UTRAXIS_PROGID}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\${UTRAXIS_PROGID}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  !insertmacro UTRAXIS_FOR_EACH_EXTENSION UTRAXIS_ADD_OPEN_WITH
  ; Tell Explorer that the menus changed
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\${UTRAXIS_PROGID}"
  !insertmacro UTRAXIS_FOR_EACH_EXTENSION UTRAXIS_REMOVE_OPEN_WITH
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
