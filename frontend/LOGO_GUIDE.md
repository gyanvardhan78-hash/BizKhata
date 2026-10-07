# Replacing the logo

Make one square logo (at least 1024 x 1024) and create these files. Keep the **same file names** and put them in
`frontend/assets/images/`, replacing the old ones. Then rebuild the APK.

| File | Size | Notes |
|---|---|---|
| `icon.png` | 1024 x 1024 | The app icon. Square, no transparent corners (Android rounds it). |
| `adaptive-icon.png` | 1024 x 1024 | Transparent background. Keep the whole logo inside the middle 66%. |
| `splash-image.png` | 1024 x 1024 | Shown when the app opens. Use a white background. |
| `logo.png` | 512 x 512 | Used inside the app (About, intro). Transparent corners are fine. |
| `notification-icon.png` | 96 x 96 | WHITE shape on a transparent background (Android turns it into a status-bar icon). |
| `favicon.png` | 256 x 256 | Only for the web version. |

The adaptive icon sits on a blue background (`#2563EB`). If your logo uses another colour, change
`backgroundColor` under `android.adaptiveIcon` in `frontend/app.json`.
