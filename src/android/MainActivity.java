package app.smitpdf.editor;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.*;
import java.util.*;
import android.util.Base64;

public final class MainActivity extends Activity {
    private static final int OPEN = 20, SAVE = 22;
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://"+HOST+"/index.html";
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private OutputStream file;
    private volatile boolean choosing;
    private long remaining;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xffffffff);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,win) -> {
                android.graphics.Insets i = win.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web = new WebView(this);
        root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                Uri u=req.getUrl();
                if("https".equals(u.getScheme()) && HOST.equals(u.getAuthority()) && u.getPath()!=null && u.getPath().matches("/[a-z0-9_]+(\\.html)?")){
                    try{
                        String key=u.getPath().substring(1);
                        boolean home=key.equals("index.html");
                        WebResourceResponse resp=new WebResourceResponse(home?"text/html":"application/octet-stream",home?"UTF-8":null,getAssets().open(key));
                        HashMap<String,String> headers=new HashMap<>();
                        headers.put("Cache-Control","no-store");
                        resp.setResponseHeaders(headers);
                        return resp;
                    }catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Missing",new HashMap<>(),new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> reply,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);
                chooser=reply;
                boolean photos=false;
                for(String type:params.getAcceptTypes()) if(type.startsWith("image/"))photos=true;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(photos?"image/*":"application/pdf");
                if(photos)i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","image/webp"});
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                try{startActivityForResult(i,OPEN);}catch(ActivityNotFoundException e){chooser.onReceiveValue(null);chooser=null;}
                return true;
            }
        });
        web.addJavascriptInterface(new SavePDF(),"SmitNative");
        web.loadUrl(HOME);
    }
    private void runJS(String js){runOnUiThread(()->{if(web!=null)web.evaluateJavascript(js,null);});}
    private void fail(){closeStream();choosing=false;runJS("window.nativeSaved(false,'Could not write this PDF. Check available storage and choose a different folder.')");}
    private synchronized void closeStream(){
        if(file!=null)try{file.close();}catch(IOException ignored){}
        file=null;
    }
    private class SavePDF {
        @JavascriptInterface public void chooseFile(final String name,final long bytes){
            if(choosing || bytes<1 || name==null || !name.endsWith(".pdf") || name.contains("/") || name.contains("\\")){fail();return;}
            choosing=true;remaining=bytes;
            runOnUiThread(()->{
                Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.setType("application/pdf");
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.putExtra(Intent.EXTRA_TITLE,name);
                try{startActivityForResult(intent,SAVE);}catch(ActivityNotFoundException e){fail();}
            });
        }
        @JavascriptInterface public boolean appendChunk(String chunk){
            synchronized(MainActivity.this){
                if(file==null||chunk==null||chunk.length()>262144)return false;
                try{
                    byte[] incoming=Base64.decode(chunk,Base64.NO_WRAP);
                    if(incoming.length>remaining)return false;
                    file.write(incoming);remaining-=incoming.length;return true;
                }catch(Exception e){return false;}
            }
        }
        @JavascriptInterface public void finishFile(){
            synchronized(MainActivity.this){
                if(file==null||remaining!=0){fail();return;}
                try{file.close();file=null;choosing=false;runJS("window.nativeSaved(true,'')");}
                catch(IOException e){fail();}
            }
        }
        @JavascriptInterface public void abortFile(){fail();}
    }
    private static boolean content(Uri u){return u!=null&&"content".equals(u.getScheme());}
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        boolean ok=result==RESULT_OK&&data!=null;
        if(request==OPEN&&chooser!=null){
            ArrayList<Uri> list=new ArrayList<>();
            if(ok){
                ClipData clip=data.getClipData();
                if(clip!=null)for(int i=0;i<clip.getItemCount();i++){Uri u=clip.getItemAt(i).getUri();if(content(u))list.add(u);}
                else if(content(data.getData()))list.add(data.getData());
            }
            chooser.onReceiveValue(list.isEmpty()?null:list.toArray(new Uri[0]));chooser=null;
        }
        if(request==SAVE&&choosing){
            if(!ok||!content(data.getData())){choosing=false;runJS("window.nativeSaved(false,'cancel')");return;}
            Uri dest=data.getData();
            new Thread(()->{
                try{
                    OutputStream out=getContentResolver().openOutputStream(dest,"w");
                    if(out==null)throw new IOException();
                    synchronized(MainActivity.this){file=new BufferedOutputStream(out);}
                    runJS("window.nativeReady()");
                }catch(Exception e){fail();}
            }).start();
        }
    }
    @Override public void onBackPressed(){
        if(web==null){finish();return;}
        web.evaluateJavascript("typeof window.backSmit==='function'&&window.backSmit()",answer->{if(!"true".equals(answer))finish();});
    }
    @Override protected void onDestroy(){
        closeStream();
        if(chooser!=null)chooser.onReceiveValue(null);
        if(web!=null){web.removeJavascriptInterface("SmitNative");web.destroy();web=null;}
        super.onDestroy();
    }
}
