!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "$(QD_WELCOME_TITLE)"
  !define MUI_WELCOMEPAGE_TEXT "$(QD_WELCOME_TEXT)"
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "$(QD_UNINSTALL_TITLE)"
  !define MUI_WELCOMEPAGE_TEXT "$(QD_UNINSTALL_TEXT)"
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    LangString QD_WELCOME_TITLE ${LANG_SIMPCHINESE} "安装 QuanDeck"
    LangString QD_WELCOME_TITLE ${LANG_ENGLISH} "Install QuanDeck"
    LangString QD_WELCOME_TEXT ${LANG_SIMPCHINESE} "QuanDeck 是本地工作台。用「帮你记」整理笔记，用「帮你想」规划方法，用「项目管理」安排任务和验收成果。$\r$\n$\r$\n笔记、画布和任务支持离线编辑。使用联网查询和 Agent 功能时需要连接相应服务。点击「下一步」选择安装范围与位置。"
    LangString QD_WELCOME_TEXT ${LANG_ENGLISH} "QuanDeck is a local workspace for notes, planning, and task delivery. Capture notes, plan on a canvas, and manage tasks and results.$\r$\n$\r$\nNotes, canvases, and tasks can be edited offline. Online lookups and agent features need their services. Select Next to choose where to install QuanDeck."
  !else
    LangString QD_UNINSTALL_TITLE ${LANG_SIMPCHINESE} "卸载 QuanDeck"
    LangString QD_UNINSTALL_TITLE ${LANG_ENGLISH} "Uninstall QuanDeck"
    LangString QD_UNINSTALL_TEXT ${LANG_SIMPCHINESE} "此向导将移除 QuanDeck 程序和快捷方式。此电脑上的笔记、项目、任务和附件会保留，重新安装后可继续使用。"
    LangString QD_UNINSTALL_TEXT ${LANG_ENGLISH} "This wizard removes the QuanDeck application and its shortcuts. Local notes, projects, tasks, and attachments are kept for later use."
  !endif
!macroend
