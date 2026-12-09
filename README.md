# NxtLyrics

<p align="center">
  <img src="assets/readme-logo.svg" width="320" alt="NxtLyrics waveform logo" />
</p>

<p align="center">Synced YouTube Music lyrics on your Windows desktop.</p>

## How to Use

### Requirements

- Windows with Rainmeter installed. [Download Rainmeter](https://www.rainmeter.net/)
- The WebNowPlaying Rainmeter plugin. Download and open `WebNowPlayingRedux_2.0.7.rmskin`. [WebNowPlaying 2.0.7 release](https://github.com/keifufu/WebNowPlaying-Rainmeter/releases/tag/2.0.7)
- Chrome or Edge for the bundled browser extension.

### Install the extension and skin

1. Download this repository with **Code → Download ZIP** and extract it to a folder you’ll keep.
2. Open `chrome://extensions` or `edge://extensions`. If WebNowPlaying is already enabled in your browser, turn that copy off. Enable **Developer mode**, click **Load unpacked**, and select the [`Extension`](Extension/) folder. The browser lists it as **WebNowPlaying (YouTube Music fix)**.
3. Create an `NxtLyrics` folder inside your Rainmeter `Skins` folder, usually `Documents\Rainmeter\Skins`. Copy `NxtLyrics.ini` and the entire `@Resources` folder into it. [Rainmeter installation guide](https://docs.rainmeter.net/manual/installing-skins/)

### Run the skin

Open **Manage Rainmeter**, click **Refresh all**, then select **NxtLyrics → NxtLyrics.ini** and click **Load**. Open or reload YouTube Music in the browser where you installed the extension, then play a song.

---

## Settings

Right-click the skin and choose **Edit NxtLyrics settings** to change the font size, position, or particle effect. Use a negative `OffsetMs` value if the lyrics show up early. Refresh the skin after saving. [Settings file](@Resources/Variables.inc)

## Troubleshooting

If the skin keeps waiting, check that the WebNowPlaying popup shows Rainmeter connected, then reload the YouTube Music tab. Synced lyrics depend on what’s available for the song.

---

## Credits

Thanks to Lastwave Lyrics and LRCLIB for the synced lyrics. [Lastwave Lyrics](https://clashgram.org/) · [LRCLIB](https://lrclib.net/)

The bundled browser extension is WebNowPlaying 3.1.0 with the YouTube Music playback fix. [WebNowPlaying](https://github.com/keifufu/WebNowPlaying) · [Playback fix](https://github.com/keifufu/WebNowPlaying/pull/62) · 