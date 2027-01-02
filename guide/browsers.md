# Browser notes

[User guide](README.md) › Browser notes

| Browser | Status |
|---|---|
| **Chrome** | The most tested browser, on macOS and Windows. |
| **Edge** | Not tested with Lobby240p. It uses Chrome's engine, so it is expected to work as Chrome does. |
| **Safari** | Tested on macOS. Needs one click or key per game (below). |
| **Firefox** | Not tested with Lobby240p. It supports what Lobby240p uses, so it may well work, but nothing is promised. |

These are the browsers of a computer. For phones and tablets, and the warning a
browser shows there, see [Play on other devices](devices.md).

Open Lobby240p at `http://127.0.0.1:8080/`, as the start script does.
Opening its HTML files directly (`file://…`) does not work.

## Safari

- **One click or key per game.** Safari starts a page's sound only after a
  click or a key press in it, and the emulator waits for its sound, so a
  game waits on a **PRESS START** screen until you click it or press Enter.
  A gamepad cannot do this (browsers do not count a gamepad press for
  sound): pressing A or Start there shows a reminder. Everything else,
  playing included, works with a gamepad alone.
- **Silent preview videos:** Safari cannot play MP3 sound inside an MP4
  video. See [Your library](library.md#preview-videos-that-are-silent-in-safari)
  for a quick fix. Three of the demo library's videos are such videos.
- Safari may take a while to notice a Bluetooth gamepad (an arcade stick
  showed up only after switching to another app and back); once it does,
  it works as in Chrome.

## Gamepads

- Browsers show a gamepad to a page only after one of its buttons is
  pressed while the page is in front.
- **Select + Start in Chrome on macOS:** with an 8BitDo Arcade Stick,
  Chrome reported Select about half a second late, so a quick Select +
  Start did not open the pause menu; holding both for a moment works. The
  likely cause is macOS, which gives a controller's Select (Share) and Home
  buttons system shortcuts (Home opened the App Store's Arcade). Turning
  those off in System Settings → Game Controllers may help.
- **Joy-Cons:** a single Joy-Con is a small sideways pad with no Select, so
  it cannot open the pause menu. Safari shows Joy-Cons without the standard
  layout: they play in games but do not drive Lobby240p's menus. Chrome on
  macOS reads them only every 3 seconds; use Safari.
- **8BitDo Arcade Stick in Switch mode:** Chrome does not show it (Safari
  does); use its PC (X) mode in Chrome.

## Fullscreen and popups

- Browsers allow fullscreen only after a mouse click or key press: a game
  started with a gamepad fills the window instead. The browser's own
  fullscreen (F11, or Ctrl+Cmd+F on macOS) always works.
- Popups need to be allowed for `127.0.0.1` only if you choose the POPUP
  WINDOW player.

## Lobby240p as an app

Lobby240p can have a window and an icon of its own, like an installed
program:

- **Chrome and Edge:** the install button at the right of the address
  bar, or the browser's menu → *Install Lobby240p*.
- **Safari on macOS:** File → *Add to Dock*.

The app opens `http://127.0.0.1:8080/`, so Lobby240p must be running
(start it as usual first); otherwise the window says it cannot connect.
Removing the app removes the window and the icon. Your games, settings
and saves are files on your disk and stay; if the browser offers to clear
the site's data as well, that only resets the settings made in
EmulatorJS's own menu.

## Speed

Most systems run at full speed on any recent computer. **PSP** games can
run below full speed (40–60 frames a second in a busy scene, measured on a
Mac in Chrome): its emulator is heavy in a browser.
