# AtCoder Companion

Import AtCoder samples, run C++ or Python 3 solutions locally, and follow official verdicts in the VS Code sidebar.

## Setup

1. Open a solutions folder in VS Code 1.120.0 or newer. Install Python 3 for Python solutions or a GCC-compatible compiler for C++.
2. In Brave or Chrome, open `brave://extensions` or `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select the project's `web/` folder and pin AtCoder Companion. Use browser extension **1.4.0** with VS Code extension **0.2.0**. Reload the browser extension after updating it.
3. Choose **Default Language** in AtCoder Companion settings. C++ is the default. Sign in to [AtCoder](https://atcoder.jp/) in your default browser, open a task and click the toolbar icon.

## Choosing a solution

Use the language selector under **Run All** on an imported task to open its `.cpp` or `.py` file. The first switch copies your cases and time limit. Each language keeps its own edits from then on. Existing source files are preserved. The selector affects this task only. **Default Language** controls future imports.

For Python, Companion runs `python` on Windows and `python3` elsewhere. Use **Python settings** to set **Python Path** to an interpreter executable or **Python Template Path** to a starter file. You can also choose **Testcases → … → Edit Python Template**. Local runs include interpreter startup in the time limit.

## Daily use

- Choose **Run All** or run one case. Use `std::cerr` in C++ or `print(value, file=sys.stderr)` after `import sys` in Python for debug output. Press **Ctrl+Alt+.** to stop a local run.
- Passing cases collapse automatically. Click a case heading to review its output and debug log. Failed cases expand, and **Run All** scrolls to the first failure if needed. To keep passing cases as you left them, turn off `atcoderhelper.autoCollapsePassedTestCases` in Settings.
- Turn on **Online Judge** below **Run All** to compile your solution with `ONLINE_JUDGE` defined and `LOCAL` undefined. This skips code guarded by `#ifndef ONLINE_JUDGE`, including local file redirection. The switch also applies to your solution during stress tests. Generators, references and submissions stay unchanged.
- The switch is off by default and syncs with `atcoderhelper.onlineJudge` in VS Code Settings. Turning it off restores your normal preset and custom flags. Remove any manual `-DONLINE_JUDGE` flag if you want the switch to control the macro.
- Switch between linked solution files to restore saved cases. Use the **Testcases** gear to configure starter templates, compiler flags and local limits.
- Choose **AtCoder Companion: Contest Timer** to start a practice countdown. Click the browser icon on a contest overview to follow the official schedule.
- Expand **Stress test** to compare your solution with a brute-force reference using generated inputs. The generator, reference and solution can each use C++ or Python.

## Submissions

For a Python solution, Companion keeps a compatible Python 3 selection on AtCoder. Otherwise it prefers CPython 3 and can use PyPy 3. If there is no compatible option, automatic submission stops.

**Submit sends your solution to AtCoder.** Companion fills the task, language and code and submits them for you. If AtCoder shows a verification check, complete it in the browser within 5 minutes and Companion submits right after; it never completes the check itself. Keep the tab open until VS Code shows the submission number. You can then close the tab while keeping your browser and VS Code running.

Expand **Submissions** for workspace history and statistics. If a verdict stalls, click its number to refresh the result from the official page. If no number appears, check **My Submissions** before retrying.

Only one Companion workspace can listen on `localhost:10043` at a time. See the [project README](https://github.com/NoobTheLoop/atcoder-companion#readme) for configuration, examples and troubleshooting.
