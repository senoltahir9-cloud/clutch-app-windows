# ClutchApp

Basketbol antrenorleri icin masaustu yonetim, taktik ve video analiz uygulamasi.

## Windows gelistirme

```powershell
npm ci
npm --prefix clutch-web ci
npm run build:web
npm start
```

## Windows EXE olusturma

```powershell
npm run build:web
npm run dist:win
```

Olusan kurulum ve portable dosyalari `dist/` klasorune yazilir.

## GitHub Actions

- `main` dalina her gonderimde kalite kontrolleri ve Windows build calisir.
- `v` ile baslayan bir etiket gonderildiginde Windows dosyalari GitHub Releases alaninda yayinlanir.
- Ornek yayin etiketi: `v1.0.0`

Windows build su dosyalari uretir:

- Kurulum EXE
- Portable EXE
- Otomatik guncelleme icin `latest.yml`
- Blockmap dosyasi
