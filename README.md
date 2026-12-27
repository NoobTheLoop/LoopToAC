# AtCoder Companion

## Requirements

- VS Code 1.120.0 or newer
- Brave or Chrome
- Python 3 for Python solutions, or a GCC-compatible compiler such as `g++` for C++ solutions
- Node.js 22 and npm if you need to build the VS Code extension from source

## Installation

### 1. Download the project

Download `atcoderhelper-0.3.1.vsix` and `atcoder-companion-web-1.5.1.zip` from the [v0.3.1 release](https://github.com/NoobTheLoop/atcoder-companion/releases/tag/v0.3.1). Extract the ZIP and keep its `web` folder on your computer.

### 2. Install the VS Code extension

Open **VS Code → Extensions → … → Install from VSIX…** and select `atcoderhelper-0.3.1.vsix`.

To build from source, download and extract the [source ZIP](https://github.com/NoobTheLoop/atcoder-companion/archive/refs/tags/v0.3.1.zip). Open a terminal in the extracted project folder and run these commands.

```sh
cd atcoderhelper
npm ci
npx @vscode/vsce package --allow-missing-repository --skip-license
```

Install the generated `.vsix` file from the `atcoderhelper` folder using **Install from VSIX…**.

### 3. Install the browser extension

1. Open `brave://extensions` or `chrome://extensions` in your default browser.
2. Enable **Developer mode** and click **Load unpacked**.
3. Select the extracted `web` folder containing `manifest.json`. If you updated the folder already loaded, click **Reload**. Check that the browser extension shows **1.5.1** and allow site access for the judges you use.
4. Pin **AtCoder Companion** to the toolbar and sign in to [AtCoder](https://atcoder.jp/) or [Codeforces](https://codeforces.com/) in your default browser.

### 4. Configure your language

**Python 3** — Check `python --version` on Windows or `python3 --version` on macOS and Linux. Select **Python 3** in **AtCoder Companion → Default Language** in VS Code Settings. For a virtual environment, set **Python Path** to its interpreter executable. If Windows uses the Python launcher, set **Python Path** to `py`.

**C++ (default)**

Run `g++ --version` in a terminal. If the command is unavailable, install a GCC-compatible compiler such as MinGW-w64 on Windows. In VS Code, press **Ctrl+Shift+P**, run **AtCoder Companion: Choose C++ Compiler**, and select the compiler executable.
