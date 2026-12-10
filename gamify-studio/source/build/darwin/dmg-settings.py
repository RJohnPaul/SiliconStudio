# dmgbuild settings for scripts/package-mac.sh:
#   dmgbuild -s dmg-settings.py -D app=<.app> -D background=<.png> [-D readme=<.txt>] <volume name> <out.dmg>
# The background is 660x440 with a @2x sibling (from dmg-background.svg via rsvg-convert); icons sit on its pads.
import os
import plistlib

app = defines['app']  # noqa: F821 (provided by dmgbuild)
readme = defines.get('readme')  # noqa: F821
name = os.path.basename(app)

with open(os.path.join(app, 'Contents', 'Info.plist'), 'rb') as f:
	icon_file = plistlib.load(f)['CFBundleIconFile']
icon = os.path.join(app, 'Contents', 'Resources', icon_file if icon_file.endswith('.icns') else icon_file + '.icns')

files = [app] + ([readme] if readme else [])
symlinks = {'Applications': '/Applications'}
format = 'ULMO'
background = defines['background']  # noqa: F821

window_rect = ((200, 120), (660, 440))
default_view = 'icon-view'
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
icon_size = 96
text_size = 13
icon_locations = {
	name: (180, 196),
	'Applications': (480, 196),
}
if readme:
	icon_locations[os.path.basename(readme)] = (330, 345)
