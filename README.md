<p align="center"><img src="assets/boltai-files-banner.png" alt="BoltAi Files" width="100%"></p>

<h1 align="center">BoltAi Files</h1>
<p align="center"><strong>Official downloads &amp; update manifest for Bolt AI</strong><br>
<a href="https://coreclips.xyz">coreclips.xyz</a> · Made in Québec by Yan</p>

## Downloads

| Product | Version | Download | SHA-256 |
|---|---|---|---|
| Bolt AI Android | **v1.26.0** (code 39) | [BoltAI-v1.26.0.apk](https://github.com/masterqc819/boltai-files/releases/download/boltai-v1.26.0/BoltAI-v1.26.0.apk) | `db46b650…d042` |
| Bolt AI Windows | **v1.7.0** | [BoltAI-Windows-v1.7.0.zip](https://github.com/masterqc819/boltai-files/releases/download/boltai-windows-v1.7.0/BoltAI-Windows-v1.7.0.zip) (single file) | `5d533e20…ba41` |
| BoltAi Gen1 | **v1.3** | [split model parts](https://github.com/masterqc819/boltai-files/releases) | in `SHA256SUMS` |

## Windows install

Download the single `BoltAI-Windows-v1.7.0.zip`, unzip it, and run
`BoltAI.exe` (unsigned: SmartScreen → More info → Run anyway).

## Update manifest

`docs/latest.json` is served by GitHub Pages at
`https://masterqc819.github.io/boltai-files/latest.json` and drives in-app
auto-update for Android, Windows, and Gen1 split downloads. Apps verify
SHA-256 and byte size before installing anything.

<p align="center"><img src="assets/site-downloads.png" alt="BoltAi downloads page" width="88%"></p>
