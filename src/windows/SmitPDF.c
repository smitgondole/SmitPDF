#define UNICODE
#define _UNICODE
#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shellapi.h>
#include "webview.h"

static HWND hw;
static ICoreWebView2Controller *controller;
static ICoreWebView2 *web;
static WCHAR html[MAX_PATH],url[4096];
typedef ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler Env;
typedef ICoreWebView2CreateCoreWebView2ControllerCompletedHandler Controller;
typedef HRESULT (WINAPI *CreateEnv)(PCWSTR,PCWSTR,ICoreWebView2EnvironmentOptions*,Env*);
static HRESULT fallback(void) {
    if((INT_PTR)ShellExecuteW(hw,L"open",html,NULL,NULL,SW_SHOWNORMAL)<=32)
        MessageBoxW(hw,L"Open SmitPDF.html in a recent version of Microsoft Edge or Google Chrome.",L"Smit PDF",MB_OK|MB_ICONINFORMATION);
    PostMessageW(hw,WM_CLOSE,0,0);
    return S_OK;
}
#define CALLBACK_DEF(K,I) \
static HRESULT STDMETHODCALLTYPE K##Query(K* self,REFIID id,void **out){ \
    if(!out)return E_POINTER;*out=NULL; \
    if(IsEqualIID(id,&IID_IUnknown)||IsEqualIID(id,&I)){*out=self;return S_OK;}return E_NOINTERFACE; \
} \
static ULONG STDMETHODCALLTYPE K##Add(K* self){return 2;} \
static ULONG STDMETHODCALLTYPE K##Release(K* self){return 1;}
CALLBACK_DEF(Env,IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler)
CALLBACK_DEF(Controller,IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler)
static void fit(void){
    if(controller&&IsWindow(hw)){
        RECT area;GetClientRect(hw,&area);
        ICoreWebView2Controller_put_Bounds(controller,area);
    }
}
static HRESULT STDMETHODCALLTYPE controllerReady(Controller *self,HRESULT result,ICoreWebView2Controller *item){
    if(FAILED(result)||!item)return fallback();
    controller=item;ICoreWebView2Controller_AddRef(item);
    if(FAILED(ICoreWebView2Controller_get_CoreWebView2(item,&web))||!web)return fallback();
    ICoreWebView2Settings *s=NULL;
    if(SUCCEEDED(ICoreWebView2_get_Settings(web,&s))&&s){
        ICoreWebView2Settings_put_IsStatusBarEnabled(s,FALSE);
        ICoreWebView2Settings_put_IsZoomControlEnabled(s,FALSE);
        ICoreWebView2Settings_put_AreDevToolsEnabled(s,FALSE);
        ICoreWebView2Settings_put_AreHostObjectsAllowed(s,FALSE);
        ICoreWebView2Settings_Release(s);
    }
    fit();ICoreWebView2Controller_put_IsVisible(item,TRUE);
    if(FAILED(ICoreWebView2_Navigate(web,url)))return fallback();
    ICoreWebView2Controller_MoveFocus(item,COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    return S_OK;
}
static ICoreWebView2CreateCoreWebView2ControllerCompletedHandlerVtbl ctlVT={ControllerQuery,ControllerAdd,ControllerRelease,controllerReady};
static Controller ctlHandler={&ctlVT};
static HRESULT STDMETHODCALLTYPE environmentReady(Env *self,HRESULT result,ICoreWebView2Environment *item){
    if(FAILED(result)||!item||FAILED(ICoreWebView2Environment_CreateCoreWebView2Controller(item,hw,&ctlHandler)))return fallback();
    return S_OK;
}
static ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandlerVtbl envVT={EnvQuery,EnvAdd,EnvRelease,environmentReady};
static Env envHandler={&envVT};
static LRESULT CALLBACK windowMsg(HWND w,UINT msg,WPARAM a,LPARAM b){
    switch(msg){
    case WM_SIZE:fit();break;
    case WM_MOVE:if(controller) ICoreWebView2Controller_NotifyParentWindowPositionChanged(controller);break;
    case WM_DPICHANGED:{
        RECT *r=(RECT*)b;
        SetWindowPos(w,NULL,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER|SWP_NOACTIVATE);
        return 0;
    }
    case WM_GETMINMAXINFO:((MINMAXINFO*)b)->ptMinTrackSize=(POINT){540,450};return 0;
    case WM_DESTROY:
        if(web){ICoreWebView2_Release(web);web=NULL;}
        if(controller){ICoreWebView2Controller_Close(controller);ICoreWebView2Controller_Release(controller);controller=NULL;}
        PostQuitMessage(0);return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
int WINAPI WinMain(HINSTANCE instance,HINSTANCE prev,LPSTR cmd,int show){
    WCHAR folder[MAX_PATH],loader[MAX_PATH],profile[MAX_PATH];DWORD n=ARRAYSIZE(url);
    DWORD length=GetModuleFileNameW(NULL,folder,MAX_PATH);
    if(!length||length>=MAX_PATH||!PathRemoveFileSpecW(folder)||!PathCombineW(html,folder,L"SmitPDF.html")||
       !PathCombineW(loader,folder,L"WebView2Loader.dll")||!PathFileExistsW(html)||
       FAILED(UrlCreateFromPathW(html,url,&n,0))){
        MessageBoxW(NULL,L"Extract all files together into a folder, then open SmitPDF.exe.",L"Smit PDF",MB_OK|MB_ICONINFORMATION);return 1;
    }
    if(FAILED(CoInitializeEx(NULL,COINIT_APARTMENTTHREADED)))return 1;
    WNDCLASSW wc={0};
    wc.lpfnWndProc=windowMsg;wc.hInstance=instance;wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(1));
    wc.hCursor=LoadCursorW(NULL,IDC_ARROW);
    wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);wc.lpszClassName=L"SmitPDFApp";
    if(!RegisterClassW(&wc))return 1;
    RECT r;SystemParametersInfoW(SPI_GETWORKAREA,0,&r,0);
    int w=min(1370,(r.right-r.left)*94/100),h=min(920,(r.bottom-r.top)*94/100);
    hw=CreateWindowExW(0,wc.lpszClassName,L"Smit PDF",WS_OVERLAPPEDWINDOW,
        (r.left+r.right-w)/2,(r.top+r.bottom-h)/2,w,h,NULL,NULL,instance,NULL);
    if(!hw)return 1;
    ShowWindow(hw,show);UpdateWindow(hw);
    HMODULE dll=LoadLibraryExW(loader,NULL,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    CreateEnv create=dll?(CreateEnv)GetProcAddress(dll,"CreateCoreWebView2EnvironmentWithOptions"):NULL;
    if(!create||FAILED(SHGetFolderPathW(NULL,CSIDL_LOCAL_APPDATA|CSIDL_FLAG_CREATE,NULL,0,profile))||
        !PathAppendW(profile,L"Smit PDF\\WebView")||FAILED(create(NULL,profile,NULL,&envHandler)))fallback();
    MSG m;
    while(GetMessageW(&m,NULL,0,0)>0){TranslateMessage(&m);DispatchMessageW(&m);}
    CoUninitialize();return 0;
}
