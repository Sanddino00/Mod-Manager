fn main() {
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon-experimental.ico");
    println!("cargo:rerun-if-changed=icons/icon-experimental.jpg");
    println!("cargo:rerun-if-changed=icons/icon.png");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=tauri.experimental.conf.json");
    tauri_build::build()
}
