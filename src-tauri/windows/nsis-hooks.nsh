!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\GVMT" "UninstallString"
  ReadRegStr $R1 SHCTX "Software\flowerdrunk\GVMT" ""
  ${If} $R0 != ""
  ${AndIf} $R1 != ""
    ExecWait '$R0 /UPDATE _?=$R1' $R2
    ${If} $R2 != 0
      MessageBox MB_ICONSTOP "无法迁移旧版 GVMT，请先手动卸载后重试。$\r$\nUnable to migrate GVMT. Uninstall it manually and try again."
      Abort
    ${EndIf}
    DeleteRegKey SHCTX "Software\flowerdrunk\GVMT"
    DeleteRegKey /ifempty SHCTX "Software\flowerdrunk"
  ${EndIf}
!macroend
