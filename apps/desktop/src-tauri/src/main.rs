// No console window behind the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Run by an agent's hook, this program only carries one call to the app that is already open.
    if aiview_lib::hook_helper() {
        return;
    }
    aiview_lib::run()
}
