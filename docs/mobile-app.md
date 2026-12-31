# Mobile app

The mobile app in `app/` and `base.apk` was not part of the web refactor and has not been changed or tested.
This page keeps the original instructions.

The app still calls the first version's services on Render and Vercel, not the new backend.
Its source also contains API keys that need rotating.

## Mobile App (APK)

### Download and Install
The Trinetra mobile application is available as an APK file for Android devices.

**APK File:** `base.apk`

### Installation Instructions

#### Method 1: Direct Installation (Android)
1. **Enable Unknown Sources:**
   - Go to Settings → Security → Unknown Sources
   - Enable "Install from Unknown Sources" or "Allow from this source"

2. **Download APK:**
   - Download the `base.apk` file from the repository
   - Transfer to your Android device via USB, email, or cloud storage

3. **Install:**
   - Open the APK file on your Android device
   - Tap "Install" when prompted
   - Grant necessary permissions (Location, Camera, Storage)

#### Method 2: Using ADB (Advanced)
```bash
# Install via ADB (Android Debug Bridge)
adb install base.apk

# Or install and grant permissions
adb install -g base.apk
```

### Mobile App Features
- **Real-time Family Tracking** with GPS coordinates
- **Emergency SOS** with one-tap ambulance booking
- **Lost Person Reporting** with photo upload
- **Offline Navigation** for Kumbh area mapping
- **Multilingual Support** for diverse pilgrim community
- **Push Notifications** for alerts and updates

### System Requirements
- **Android Version:** 6.0 (API level 23) or higher
- **RAM:** 2GB minimum, 4GB recommended
- **Storage:** 100MB available space
- **Network:** WiFi or 4G/5G for real-time features
- **Permissions:** Location, Camera, Storage, Network Access

## Mobile App Troubleshooting

### Common APK Installation Issues

1. **Installation Blocked by Security**
   ```bash
   # Solution: Enable Unknown Sources
   Settings → Security → Unknown Sources → Enable
   ```

2. **Permission Denied Error**
   ```bash
   # Grant all required permissions during installation
   - Location Access
   - Camera Access
   - Storage Access
   - Network Access
   ```

3. **App Crashes on Startup**
   ```bash
   # Check system requirements
   - Android 6.0+ required
   - 2GB RAM minimum
   - 100MB free storage
   ```

4. **GPS/Location Not Working**
   ```bash
   # Enable location services
   Settings → Location → Enable
   Settings → Apps → Trinetra → Permissions → Location → Allow
   ```

5. **Network Connection Issues**
   ```bash
   # Check network settings
   - WiFi or 4G/5G connection required
   - Firewall settings
   - VPN conflicts
   ```
