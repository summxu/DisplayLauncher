Option Explicit

Dim shell, files, exe, command, arg, result
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
shell.CurrentDirectory = files.GetParentFolderName(WScript.ScriptFullName)
exe = "node_modules\electron\dist\electron.exe"

' A fresh npm installation may not have downloaded Electron yet.
If Not files.FileExists(exe) Then
    If Not files.FileExists("node_modules\electron\install.js") Then WScript.Quit 2
    result = shell.Run("node.exe node_modules\electron\install.js", 0, True)
    If result <> 0 Then WScript.Quit result
End If

command = exe & " ."
For Each arg In WScript.Arguments
    command = command & " """ & arg & """"
Next
shell.Run command, 1, False
