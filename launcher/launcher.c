/* Sill.exe: starts the engine as Sill. Without -app, firefox.exe would open as Firefox, with Firefox's profile.
   A folder holding portable.txt keeps its data beside the program instead of in AppData. */
#include <windows.h>
#include <shellapi.h>
#include <wchar.h>

/* The command line after our own name, exactly as it was given. */
static const wchar_t *rest(const wchar_t *p) {
  int quoted = 0;
  for (; *p && (quoted || (*p != L' ' && *p != L'\t')); p++)
    if (*p == L'"') quoted = !quoted;
  while (*p == L' ' || *p == L'\t') p++;
  return p;
}

int WINAPI wWinMain(HINSTANCE a, HINSTANCE b, LPWSTR c, int show) {
  static wchar_t dir[32768], exe[32768], line[65536], data[32768], mark[32768];
  DWORD n = GetModuleFileNameW(NULL, dir, 32000);
  if (!n || n >= 32000) return 1;
  *wcsrchr(dir, L'\\') = 0;
  _snwprintf(exe, 32767, L"%ls\\engine\\firefox.exe", dir);
  _snwprintf(mark, 32767, L"%ls\\portable.txt", dir);
  _snwprintf(data, 32767, L"%ls\\Data", dir);
  int portable = GetFileAttributesW(mark) != INVALID_FILE_ATTRIBUTES;
  const wchar_t *args = rest(GetCommandLineW());
  /* -app has to come first: the engine removes it before it checks the rest. */
  int len = _snwprintf(line, 65535, L"\"%ls\" -app \"%ls\\engine\\browser\\application.ini\"", exe, dir);
  if (portable) {
    CreateDirectoryW(data, NULL);
    len += _snwprintf(line + len, 65535 - len, L" -profile \"%ls\"", data);
  }
  if (len < 0 || wcslen(args) + len + 2 > 32767) return 1;
  if (*args) { wcscat(line, L" "); wcscat(line, args); }

  STARTUPINFOW si; PROCESS_INFORMATION pi;
  ZeroMemory(&si, sizeof si); si.cb = sizeof si;
  GetStartupInfoW(&si);
  si.lpReserved = NULL; si.lpReserved2 = NULL; si.cbReserved2 = 0;
  if (!CreateProcessW(exe, line, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
    MessageBoxW(NULL, L"Sill can\x2019t start because part of it is missing. Install it again to fix this.", L"Sill", MB_ICONERROR);
    return 1;
  }
  AllowSetForegroundWindow(pi.dwProcessId);
  CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
  return 0;
}
