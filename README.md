<p align="center"><img src="assets/boltai-files-banner.png" alt="BoltAi Files" width="100%"></p>

<h1 align="center">BoltAi Files</h1>
<p align="center"><strong>Official downloads &amp; update manifest for Bolt AI</strong><br>
<a href="https://coreclips.xyz">coreclips.xyz</a> · Made in Québec by Yan</p>

## Downloads

| Product | Version | Download | SHA-256 |
|---|---|---|---|
| Bolt AI Android | **v1.21.0** (code 34) | [BoltAI-v1.21.0.apk](https://github.com/masterqc819/boltai-files/releases/download/boltai-v1.21.0/BoltAI-v1.21.0.apk) | `3a193600…b4088` |
| Bolt AI Windows | **v1.6.0** | [6 split parts](https://github.com/masterqc819/boltai-files/releases/tag/boltai-windows-v1.6.0) | `6e09c439…59292` (joined zip) |
| BoltAi Gen1 | **v1.3** | [split model parts](https://github.com/masterqc819/boltai-files/releases) | in `SHA256SUMS` |

## Windows split join

Download all 6 `.part` files into one folder, then:

```bat
copy /b BoltAI-Windows-v1.6.0.zip.part00+BoltAI-Windows-v1.6.0.zip.part01+BoltAI-Windows-v1.6.0.zip.part02+BoltAI-Windows-v1.6.0.zip.part03+BoltAI-Windows-v1.6.0.zip.part04+BoltAI-Windows-v1.6.0.zip.part05 BoltAI-Windows-v1.6.0.zip
```

Unzip and run `BoltAI.exe` (unsigned: SmartScreen → More info → Run anyway).

## Update manifest

`docs/latest.json` is served by GitHub Pages at
`https://masterqc819.github.io/boltai-files/latest.json` and drives in-app
auto-update for Android, Windows parts, and Gen1 split downloads. Apps verify
SHA-256 and byte size before installing anything.

<p align="center"><img src="assets/site-downloads.png" alt="BoltAi downloads page" width="88%"></p>
