// Bez okna konsoli w wydaniu na Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    danaco_too_windows_lib::run()
}
