# Free My TV: guide for AI assistants

The full guide is [CLAUDE.md](CLAUDE.md): read it first and follow it (it is written for any assistant, not only
Claude Code). Most people ask in plain words, like "Install Free My TV on my TV at 192.168.1.50. I live in Lisbon.",
and don't know what a terminal is: explain each step simply, and ask before anything that changes their TV or computer.

## Local Windows Samsung Tizen build & signing setup (this fork)

- **Python command:** use `python` (not `python3`) on Windows in this environment.
- **Tizen Studio path:** `C:\tizen-studio` (`tizen.bat` in `C:\tizen-studio\tools\ide\bin\tizen.bat`, `sdb.exe` in `C:\tizen-studio\tools\sdb.exe`, standalone Certificate Manager + Samsung Certificate Extension in `C:\tizen-studio\tools\certificate-manager\certificate-manager.exe`).
- **Active Samsung certificate profile:** `free-my-tv-2`, registered in `C:\tizen-studio-data\profile\profiles.xml` and pointing to `%USERPROFILE%\SamsungCertificate\free-my-tv-2\` (`author.p12`/`.pwd` and `distributor.p12`/`.pwd`).
  - If `C:\tizen-studio\tools\ide\bin\tizen.bat security-profiles list` ever shows empty after using Certificate Manager, confirm `C:\tizen-studio-data\profile\profiles.xml` still contains the `free-my-tv-2` `<profile>` entry pointing to those `.p12`/`.pwd` files.
  - **Security:** NEVER print, copy, or commit `.p12`, `.pwd`, `profiles.xml`, `config.properties`, `*.wgt`, or the TV's DUID.
- **Rebuild, sign, and install commands:**
  ```powershell
  # Free the exclusive SDB port 26101 (also close TizenBrew Installer if open)
  C:\tizen-studio\tools\sdb.exe disconnect <TV_IP>:26101

  # Build and sign FreeMyTV-tizen.wgt using the existing Samsung profile
  python tizen/build.py --sign free-my-tv-2

  # Install on the TV (only when the user asks; use --uninstall first if switching certificates)
  python tizen/install.py <TV_IP>
  ```
- See [tizen/SAMSUNG_HOME_BUTTON.md](tizen/SAMSUNG_HOME_BUTTON.md) for the Samsung Home button notes and [web/hidden-apps.js](web/hidden-apps.js) for the centralized hidden apps list.
