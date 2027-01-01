# <img src="duck.png" height="28" alt=""> flood focus

a Mac study timer. stop working and your screen floods, get back to work and it drains! there's a duck.

**Needs:** an Apple silicon Mac (M1 or later) on macOS 15 or later.

## install

1. download [FloodFocus.zip](https://github.com/claireyluo/floodfocus/releases/latest/download/FloodFocus.zip), unzip it and open the app.
2. Your Mac will block it, because I haven't paid Apple to verify it. Go to **System Settings → Privacy & Security → Open Anyway**. You only do this once.
2. you may need to override to open the app thorugh **system settings → privacy & security → open anyway**, or you can build it yourself 

```
git clone https://github.com/claireyluo/floodfocus.git
cd floodfocus && ./build.sh && open FloodFocus.app
```

## use

- pick your time, pick how long you can be idle, and press **start**.
- typing drains the water fastest, but clicking and scrolling work too
- the duck in your menu bar shows or hides the popup.

this app only checks how long ago you typed, clicked or scrolled, never what you typed.
