use std::{env, fs, path::PathBuf};

fn write_fallback_icon() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let icon_dir = manifest_dir.join("icons");
    let icon_path = icon_dir.join("icon.ico");

    if icon_path.exists() {
        return;
    }

    fs::create_dir_all(&icon_dir).expect("create Tauri icon directory");

    // A valid 32x32, 32-bit ICO image. The blue tile and white W mark
    // provide a legible fallback until a final branded icon is supplied.
    let width: u32 = 32;
    let height: u32 = 32;
    let pixel_bytes = width * height * 4;
    let mask_bytes = height * 4;
    let image_bytes = 40 + pixel_bytes + mask_bytes;

    let mut bytes = Vec::with_capacity(22 + image_bytes as usize);
    bytes.extend_from_slice(&[0, 0, 1, 0, 1, 0]); // ICONDIR
    bytes.extend_from_slice(&[
        width as u8, height as u8, 0, 0, 1, 0, 32, 0,
    ]);
    bytes.extend_from_slice(&image_bytes.to_le_bytes());
    bytes.extend_from_slice(&22u32.to_le_bytes());

    // BITMAPINFOHEADER; ICO DIB height includes XOR and AND masks.
    bytes.extend_from_slice(&40u32.to_le_bytes());
    bytes.extend_from_slice(&(width as i32).to_le_bytes());
    bytes.extend_from_slice(&((height * 2) as i32).to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&32u16.to_le_bytes());
    bytes.extend_from_slice(&0u32.to_le_bytes());
    bytes.extend_from_slice(&pixel_bytes.to_le_bytes());
    bytes.extend_from_slice(&[0u8; 16]);

    // Bottom-up BGRA pixels: blue background with a simple white W.
    for y in (0..height).rev() {
        for x in 0..width {
            let mark = (y >= 10 && y <= 22)
                && ((x >= 7 && x <= 10 && (y >= 10 + (x - 7) * 2))
                    || (x >= 12 && x <= 15 && (y >= 16 - (x - 12)))
                    || (x >= 16 && x <= 19 && (y >= 13 + (x - 16)))
                    || (x >= 21 && x <= 24 && (y >= 10 + (24 - x) * 2)));
            if mark {
                bytes.extend_from_slice(&[255, 255, 255, 255]);
            } else {
                bytes.extend_from_slice(&[150, 83, 22, 255]);
            }
        }
    }

    // Fully opaque AND mask.
    bytes.resize(bytes.len() + mask_bytes as usize, 0);
    fs::write(&icon_path, bytes).expect("write fallback Windows icon");
}

fn main() {
    write_fallback_icon();
    tauri_build::build()
}
