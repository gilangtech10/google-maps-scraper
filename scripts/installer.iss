; Compiled by scripts/build_installer.py. Installs for the current user only, so Windows asks for no administrator.
#ifndef Version
  #define Version "0.0.0"
#endif
#define Name "Google Maps Scraper"

[Setup]
AppId={{6F0B0C52-6C1E-4B0E-9E1B-7D0B4C9A5E21}
AppName={#Name}
AppVersion={#Version}
AppPublisher=gilangtech10
AppPublisherURL=https://github.com/gilangtech10/google-maps-scraper
AppMutex=GoogleMapsScraper.SingleInstance
DefaultDirName={autopf}\{#Name}
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\build
OutputBaseFilename=GoogleMapsScraper-Setup-{#Version}
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\app\assets\icon.ico
Compression=lzma2/max
SolidCompression=yes
LZMAUseSeparateProcess=yes
WizardStyle=modern

[Tasks]
Name: desktopicon; Description: "{cm:CreateDesktopIcon}"

[InstallDelete]
; an update replaces the program completely; the user's data is somewhere else
Type: filesandordirs; Name: "{app}\python"
Type: filesandordirs; Name: "{app}\app"

[Files]
Source: "..\build\app\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\python\pythonw.exe"; Parameters: "-E -s ""{app}\app\app.py"""; WorkingDir: "{app}\app"; IconFilename: "{app}\app\assets\icon.ico"; AppUserModelID: "GoogleMapsScraper.Desktop"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\python\pythonw.exe"; Parameters: "-E -s ""{app}\app\app.py"""; WorkingDir: "{app}\app"; IconFilename: "{app}\app\assets\icon.ico"; AppUserModelID: "GoogleMapsScraper.Desktop"; Tasks: desktopicon

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: "-E -s ""{app}\app\app.py"""; WorkingDir: "{app}\app"; Description: "{cm:LaunchProgram,{#Name}}"; Flags: nowait postinstall skipifsilent

[Code]
{ the database server may still be up after a crash, and would keep its own files locked }
procedure StopDatabase;
var
  Code: Integer;
begin
  if FileExists(ExpandConstant('{app}\app\app.py')) then
    Exec(ExpandConstant('{app}\python\pythonw.exe'), '-E -s "' + ExpandConstant('{app}\app\app.py') + '" --stop-database',
      '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopDatabase;
  Result := '';
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
begin
  if Step = usUninstall then
    StopDatabase;
  if (Step = usPostUninstall) and not UninstallSilent then
    if MsgBox('Also delete all collected places, leads, notes and settings?' + #13#10#13#10 +
        'This cannot be undone. Choose No to keep them for a later installation.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    begin
      DelTree(ExpandConstant('{localappdata}\GoogleMapsScraper'), True, True, True);
      DelTree(ExpandConstant('{userappdata}\GoogleMapsScraper'), True, True, True);
    end;
end;
