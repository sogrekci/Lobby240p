# Play on other devices

[User guide](README.md) › Play on other devices

A phone, a tablet or another computer at home can open Lobby240p in its
browser and play your games there. Nothing is installed on it.

- **The game runs on the device;** your games and saves stay on the computer
  that runs Lobby240p. A game saved on the phone can go on at the computer.
- **The computer has to be on,** with Lobby240p running, and both in the same
  home network.
- **It is off until you switch it on,** and each device is let in once by you.

**To play together on the computer's screen**, a phone can also be just a
controller, without pairing: see [Phones as controllers](#phones-as-controllers).

Tried so far: an iPhone with iOS 27 (Safari). iPads, Android devices, and PSP
and DOS games on a device have not been tried yet.

## Switch it on

![HOME NETWORK in SETTINGS, with the code for a new device](img/home-network.webp)

On the computer, open SETTINGS → **HOME NETWORK** and switch **LAN access** on.
The top of the section shows the address of your computer, for example
`http://192.168.1.20:8080`, and **LAN ON** at the top right of the screen says
that it is on.

If the computer's firewall asks whether Node.js may accept connections, allow
it, on private networks only if it lets you choose.

LAN access stays on until you switch it off: also after a restart, and when a
laptop joins another network. Switch it on only in a network you trust, and off
before you use the computer in a café or a hotel.

## Pair a device

Each device is paired once:

1. On the computer choose **PAIR A DEVICE**. It shows a QR code and six numbers,
   for one device and for 5 minutes.
2. Point the camera of the phone or tablet at the QR code and open the link. Or
   type the address into the device's browser, with the `http://`.
3. The device shows **A WARNING COMES NEXT** and how to pass your browser's
   warning ([below](#the-browsers-warning)). Choose **CONTINUE**.
4. With the QR code the device is paired now. Without it, type the six numbers.

Lobby240p opens on the device. Keep this page as a bookmark or an icon on the
home screen: its address begins with `https://` and goes straight to your games.

Five wrong codes use a code up; **SHOW CODE** makes a new one. Up to 20 devices
can be paired.

### The browser's warning

The browser says that the connection is not private, or not secure. **That is
expected.** The connection is encrypted, with a certificate your own computer
made; browsers trust only certificates that a known company vouches for.

| Browser | What to choose |
|---|---|
| Safari | Show Details → visit this website → Visit Website |
| Chrome | Advanced → Proceed to … |
| Edge | Advanced → Continue to … |
| Firefox | Advanced → Accept the Risk and Continue |

The words can differ a little between versions. **If nothing happens in Safari,
reload the page.** The browser may ask again after a while, or when the
computer's address changes.

Pass this warning only for your own computer's address, never for a site on the
internet.

## Play by touch

![A game on a phone held sideways, with the buttons at its sides](img/touch.webp)

On a phone or a tablet a game shows the buttons of its system on the screen.

- Held upright, the picture is above the buttons; held sideways it is larger,
  with the buttons at its sides.
- **❚❚** at the top right opens the [pause menu](playing.md#the-pause-menu):
  save, leave, shaders and cheats.
- The buttons go away when you press a key or a gamepad's button, and come back
  when you touch the screen.

The rest of Lobby240p works by touch too, but is laid out for a larger screen:
on a phone you scroll to reach PLAY.

Home computers and DOS games have no keyboard on the screen. If a game stays
silent or waits on PRESS START, tap it once.

## Phones as controllers

![CONTROLLERS over a paused game: the QR code and the players](img/controllers.webp)

The game runs on the computer and everybody looks at its screen; each phone is
the controller of one player. Nothing is installed on the phone, it is not
paired, and its browser does not warn.

1. Start a game on the computer, open the [pause menu](playing.md#the-pause-menu)
   and choose **CONTROLLERS**. If LAN access is off, it offers to switch it on
   ([what that means](#switch-it-on)).
2. Point the phone's camera at the QR code and open the link. Or open the address
   shown there, ending in `/pad`, and type the six numbers.
3. Press any button on the phone: a light shows which player it is.
4. Choose **BACK TO THE GAME**.

![A phone as a controller, held sideways](img/pad.webp)

- **The buttons are those of the running system.** Start another game and they
  change by themselves; the phones stay connected.
- **✚ / ◉** at the top changes between a D-pad and a stick. The Nintendo 64 and
  the PSP have both at once.
- **Who is who:** a phone gets the first free player from 2 on; the keyboard or the
  first gamepad is player 1. Tap **PLAYER 2** on the phone to take another free
  player; player 1 is free too when no gamepad has it.
- **❚❚** pauses the game for everybody. Saving and leaving are done on the
  computer, and so is choosing a game.
- **When a phone's screen goes dark** or its browser is left, the computer says
  that the player lost the connection. Open the page again within a minute and
  the phone is the same player.
- **CLOSE FOR PHONES** in CONTROLLERS ends it for all phones. LAN access stays as
  it is.

Up to four play, as far as the game and its system allow: Super Nintendo games
take two here. Demo games and computer games without touch buttons cannot be
played with a phone.

## What is shared and what is not

| | |
|---|---|
| **Shared by all** | your games, saves, Favorites, play history and collections |
| **Each device's own** | its settings (volume, shaders, the list …) and the place in the library where you were |
| **Only on the computer** | deleting saves, changing collections, folders, EmulatorJS, cheats and updates, pairing devices |

What you change in SETTINGS on a device is kept in that browser and leaves the
computer alone. **AS ON THE COMPUTER**, the last section there, forgets it.

Two people can play different games at the same time. Do not play the **same**
game on two devices at once: the save written last is the one that counts
(the older ones stay in the game's [list of saves](saves.md)).

## Remove a device

SETTINGS → HOME NETWORK lists the paired devices. **REMOVE**, pressed twice,
shuts one out; a game running there goes on until it is left. Its saves and
plays stay. Remove a device that you sell or lose.

## How safe it is

- Without a code from your computer's screen, a device in your network sees the
  pairing page and nothing else.
- A paired device can play and save, but not change Lobby240p or delete
  anything. Pair only devices of people you trust.
- A phone as a controller needs the code on your computer's screen. It can press
  the buttons of its player and pause the game, nothing else. Its connection
  is not encrypted: what goes over it is the code and the buttons.
- Nothing is opened to the internet, and there is no account.
- The folder `settings/` holds the key of your certificate. Do not give that
  folder to others.

The details are in [docs/security.md](https://github.com/sogrekci/Lobby240p/blob/main/docs/security.md).

## When it does not work

- **The device finds nothing at the address:** check that both are in the same
  network (not a guest network, mobile data or a VPN), that Lobby240p runs, and
  that the computer's firewall lets Node.js accept connections. A sleeping
  computer does not answer.
- **NO HOME NETWORK:** the computer is not connected to one. Lobby240p looks
  again by itself.
- **NOT REACHABLE:** another program uses the port. Close it, or start
  Lobby240p [on another port](getting-started.md#start-lobby240p).
- **It worked yesterday:** the router may have given the computer another
  address. HOME NETWORK shows the one of today. At a new address the browser
  warns again and the device has to be paired again. Many routers can give a
  computer a fixed address.
- **The code is not taken:** it is good for 5 minutes and five tries. Choose
  SHOW CODE for a new one.
- **The device asks for a code again:** it was removed, or its browser's data
  was cleared (private windows forget it each time). Pair it again.
- **NO DEVICE GETS IN:** `settings/devices.json` is damaged. Fix or remove the
  file; without it every device has to be paired again.
- **A phone as a controller answers late:** stay near the router, and use its 5 GHz
  network if it has one.
- **CONTROLLERS is not in the pause menu:** the game is a demo, or it is not
  played on the computer that runs Lobby240p.
- **Games are slow:** heavy systems (PlayStation, PSP, Nintendo 64) need a fast
  phone or tablet. Make sure the address in the browser begins with `https://`
  once you are past the warning.
