Option Explicit

Dim shell, files, exe, command, arg
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
shell.CurrentDirectory = files.GetParentFolderName(WScript.ScriptFullName)
exe = "node_modules\electron\dist\electron.exe"
If Not files.FileExists(exe) Then WScript.Quit 2

command = exe & " . --stop"
For Each arg In WScript.Arguments
    command = command & " """ & arg & """"
Next
WScript.Quit shell.Run(command, 0, True)
