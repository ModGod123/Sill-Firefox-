; Built by scripts/windows.ps1:  iscc /DVersion=0.1.0 /DSource=out\Sill installer\sill.iss
; It has its own name, folder and settings, so it can sit beside the Chromium version of Sill.
#define Name "Sill Gecko"
#define Id "MJAGraphics.SillGecko"

[Setup]
AppId={{6E0D8E2C-5C39-4B0C-9A7B-1E6A0B6B51F4}
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name} {#Version}
AppPublisher=MJA GRAPHICS
AppPublisherURL=https://github.com/ModGod123/Sill-Firefox-
DefaultDirName={localappdata}\Programs\{#Name}
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableReadyPage=yes
ChangesAssociations=yes
CloseApplications=force
RestartApplications=no
UninstallDisplayIcon={app}\Sill.exe
UninstallDisplayName={#Name}
SetupIconFile=..\branding\icon.ico
WizardStyle=modern
WizardImageFile=installerSidebar.bmp
WizardSmallImageFile=small.bmp
Compression=lzma2/max
SolidCompression=yes
OutputDir=..\release
OutputBaseFilename=Sill-Gecko-Setup-{#Version}
VersionInfoVersion={#Version}

[Messages]
WelcomeLabel1=Welcome to Sill
WelcomeLabel2=This installs Sill {#Version}, the version built on the Gecko engine.%n%nIf it’s already installed, this updates it. Your tabs, bookmarks and settings are kept.
FinishedHeadingLabel=Sill is ready
FinishedLabel=You can open Sill Gecko from the Start Menu at any time.%n%nTo make it yours, open the menu and choose Settings, or right-click any bar.
FinishedLabelNoIcons=You can open Sill Gecko from the Start Menu at any time.

[Tasks]
Name: desktop; Description: "Put a shortcut on the desktop"

[InstallDelete]
; A new engine must not mix with files left from the old one.
Type: filesandordirs; Name: "{app}\engine"

[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Excludes: "portable.txt"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{userprograms}\{#Name}"; Filename: "{app}\Sill.exe"; AppUserModelID: "{#Id}"
Name: "{userdesktop}\{#Name}"; Filename: "{app}\Sill.exe"; AppUserModelID: "{#Id}"; Tasks: desktop

[Registry]
; The engine looks its taskbar identity up here. Matching the shortcut's makes "Pin to taskbar" pin Sill.exe.
Root: HKCU; Subkey: "Software\Mozilla\Sill\TaskBarIDs"; ValueType: string; ValueName: "{app}\engine"; ValueData: "{#Id}"; Flags: uninsdeletevalue uninsdeletekeyifempty
; Tells Windows that Sill is a web browser, so it's listed under Default apps.
Root: HKCU; Subkey: "Software\Classes\SillGeckoHTML"; ValueType: string; ValueData: "Sill HTML Document"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\SillGeckoHTML"; ValueType: string; ValueName: "AppUserModelID"; ValueData: "{#Id}"
Root: HKCU; Subkey: "Software\Classes\SillGeckoHTML\Application"; ValueType: string; ValueName: "ApplicationName"; ValueData: "{#Name}"
Root: HKCU; Subkey: "Software\Classes\SillGeckoHTML\Application"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\Sill.exe,0"
Root: HKCU; Subkey: "Software\Classes\SillGeckoHTML\DefaultIcon"; ValueType: string; ValueData: "{app}\Sill.exe,0"
Root: HKCU; Subkey: "Software\Classes\SillGeckoHTML\shell\open\command"; ValueType: string; ValueData: """{app}\Sill.exe"" -osint -url ""%1"""
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\{#Name}"; ValueType: string; ValueData: "{#Name}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\{#Name}\DefaultIcon"; ValueType: string; ValueData: "{app}\Sill.exe,0"
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\{#Name}\shell\open\command"; ValueType: string; ValueData: """{app}\Sill.exe"""
#define Caps "Software\Clients\StartMenuInternet\Sill Gecko\Capabilities"
Root: HKCU; Subkey: "{#Caps}"; ValueType: string; ValueName: "ApplicationName"; ValueData: "{#Name}"
Root: HKCU; Subkey: "{#Caps}"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "A customizable web browser"
Root: HKCU; Subkey: "{#Caps}"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\Sill.exe,0"
Root: HKCU; Subkey: "{#Caps}\StartMenu"; ValueType: string; ValueName: "StartMenuInternet"; ValueData: "{#Name}"
Root: HKCU; Subkey: "{#Caps}\URLAssociations"; ValueType: string; ValueName: "http"; ValueData: "SillGeckoHTML"
Root: HKCU; Subkey: "{#Caps}\URLAssociations"; ValueType: string; ValueName: "https"; ValueData: "SillGeckoHTML"
Root: HKCU; Subkey: "{#Caps}\FileAssociations"; ValueType: string; ValueName: ".htm"; ValueData: "SillGeckoHTML"
Root: HKCU; Subkey: "{#Caps}\FileAssociations"; ValueType: string; ValueName: ".html"; ValueData: "SillGeckoHTML"
Root: HKCU; Subkey: "{#Caps}\FileAssociations"; ValueType: string; ValueName: ".xhtml"; ValueData: "SillGeckoHTML"
Root: HKCU; Subkey: "{#Caps}\FileAssociations"; ValueType: string; ValueName: ".svg"; ValueData: "SillGeckoHTML"
Root: HKCU; Subkey: "{#Caps}\FileAssociations"; ValueType: string; ValueName: ".pdf"; ValueData: "SillGeckoHTML"
Root: HKCU; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "{#Name}"; ValueData: "{#Caps}"; Flags: uninsdeletevalue

[Run]
Filename: "{app}\Sill.exe"; Description: "Open Sill now"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\engine"

[Code]
procedure InitializeWizard;
begin
  { Sill's Daybreak colors }
  WizardForm.Color := $FCFCFA;
  WizardForm.MainPanel.Color := $E6E3D9;
  WizardForm.WelcomePage.Color := $FCFCFA;
  WizardForm.FinishedPage.Color := $FCFCFA;
  WizardForm.InnerPage.Color := $FCFCFA;
  WizardForm.WelcomeLabel1.Font.Color := $2B2417;
  WizardForm.FinishedHeadingLabel.Font.Color := $2B2417;
  WizardForm.PageNameLabel.Font.Color := $2B2417;
end;
