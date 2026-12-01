import os

# Headless DMG layout configuration used by `dmgbuild` in CI so mounting the
# disk image automatically pops open a drag-to-Applications Finder window.
application = defines.get("app", "Courier.app")
appname = os.path.basename(application)

format = "UDZO"
compression_level = 9
files = [application]
symlinks = {"Applications": "/Applications"}
icon = defines.get("icon", "src-tauri/icons/icon.icns")

background = "builtin-arrow"
window_rect = ((200, 200), (640, 280))
default_view = "icon-view"
include_icon_view_settings = True
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
icon_size = 96
text_size = 13

icon_locations = {
    appname: (140, 120),
    "Applications": (500, 120),
}
