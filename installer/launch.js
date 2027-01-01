// What the shortcuts run, through wscript.exe: starts src\server\launch.ts without showing a console window.
// This is JScript for Windows Script Host, not Node.
// The shortcuts must not point to conhost.exe: Task Manager then shows every console program as "Longshelf".
var app = new ActiveXObject('Scripting.FileSystemObject').GetParentFolderName(WScript.ScriptFullName);
var command = '"' + app + '\\node.exe" "' + app + '\\src\\server\\launch.ts"';
for (var i = 0; i < WScript.Arguments.length; i++) command += ' "' + WScript.Arguments(i) + '"';
new ActiveXObject('WScript.Shell').Run(command, 0, false);
