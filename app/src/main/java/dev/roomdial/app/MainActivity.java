package dev.roomdial.app;

import android.app.Activity;
import android.provider.DocumentsContract;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.view.*;
import android.webkit.*;
import android.Manifest;
import android.content.pm.PackageManager;
import java.io.*;
import org.json.JSONObject;

public class MainActivity extends Activity {
    static final String HOST="appassets.androidplatform.net";
    static final String PAGE="https://"+HOST+"/index.html";
    WebView view;
    Cloud cloud; Uri hueCallback;
    PermissionRequest pending;
    private static final int READ=Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private String root(){return getPreferences(0).getString("lyricTree","");}
    private void setRoot(String value){
        String old=root();
        getPreferences(0).edit().putString("lyricTree",value).apply();
        if(!old.isEmpty()&&!old.equals(value))try{
            getContentResolver().releasePersistableUriPermission(Uri.parse(old),READ);
        }catch(Exception ignored){}
        if(PAGE.equals(view.getUrl()))view.evaluateJavascript("window.folderChanged && window.folderChanged("+!value.isEmpty()+")",null);
    }
    private WebResourceResponse folderRead(Uri request){
        org.json.JSONArray files=new org.json.JSONArray();
        try{
            String path=root();
            if(!path.isEmpty()){
                Uri tree=Uri.parse(path);
                String key=request.getQueryParameter("key"),id=request.getQueryParameter("id");
                Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
                try(android.database.Cursor c=getContentResolver().query(children,new String[]{
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,DocumentsContract.Document.COLUMN_DISPLAY_NAME},null,null,null)){
                    while(c!=null && c.moveToNext() && files.length()<8){
                        String name=c.getString(1);
                        if(name==null)continue;
                        String stem=name.replaceFirst("(?i)([.]lyricsfile)?[.](yaml|yml|lyricsfile|ttml|lrc)$","");
                        if(stem.equals(name)||(!stem.equalsIgnoreCase(key)&&!stem.equalsIgnoreCase(request.getQueryParameter("full"))&&!stem.equals(id)))continue;
                        Uri file=DocumentsContract.buildDocumentUriUsingTree(tree,c.getString(0));
                        try(InputStream in=getContentResolver().openInputStream(file)){
                            ByteArrayOutputStream b=new ByteArrayOutputStream();
                            byte[] buf=new byte[8192];int n;
                            while(b.size()<=262144 && (n=in.read(buf))>0)b.write(buf,0,n);
                            if(b.size()<=262144)files.put(new JSONObject().put("name",name).put("text",b.toString("UTF-8")));
                        }catch(IOException ignored){}
                    }
                }
            }
        }catch(Exception ex){return new WebResourceResponse("application/json","UTF-8",new ByteArrayInputStream("null".getBytes()));}
        return new WebResourceResponse("application/json","UTF-8",new ByteArrayInputStream(files.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }
    ValueCallback<Uri[]> picker;
    Photos photos;
    public void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==19){photos.picked(result==RESULT_OK&&data!=null?data.getData():null);return;}
        if(code==32){
            if(result==RESULT_OK&&data!=null&&data.getData()!=null)try{
                getContentResolver().takePersistableUriPermission(data.getData(),READ);
                setRoot(data.getData().toString());
            }catch(Exception ex){android.widget.Toast.makeText(this,"Folder access unavailable",1).show();}
            return;
        }
        if(code!=31 || picker==null)return;
        ValueCallback<Uri[]> done=picker;
        picker=null;
        java.util.ArrayList<Uri> files=new java.util.ArrayList<>();
        if(result==RESULT_OK && data!=null){
            android.content.ClipData clip=data.getClipData();
            int n=clip==null?1:clip.getItemCount();
            for(int i=0;i<n && i<100;i++){
                Uri uri=clip==null?data.getData():clip.getItemAt(i).getUri();
                if(uri!=null && "content".equals(uri.getScheme()) &&
                    checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION)==PackageManager.PERMISSION_GRANTED)files.add(uri);
            }
        }
        done.onReceiveValue(files.isEmpty()?null:files.toArray(new Uri[0]));
    }
    boolean ready;
    String callback;
    void bars(){
        getWindow().getDecorView().setSystemUiVisibility(5894);
    }
    public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        bars();
        view=new WebView(this);
        view.setBackgroundColor(0xff09090c);
        setContentView(view);
        WebSettings s=view.getSettings();
        s.setJavaScriptEnabled(true);
        photos=new Photos(this);view.addJavascriptInterface(photos,"Photos");
        cloud=new Cloud(this); view.addJavascriptInterface(cloud,"HueCloud");
        view.addJavascriptInterface(new Hue(this),"Hue");
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        view.setWebViewClient(new WebViewClient(){
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r){
                Uri u=r.getUrl();
                if(!HOST.equals(u.getHost()))return null;
                if("/library".equals(u.getPath()) && !r.isForMainFrame() && "https".equals(u.getScheme()))return folderRead(u);
                String name=u.getLastPathSegment();
                if(name!=null && name.matches("[a-z0-9]+[.](html|css|js|webp|ttf)")){
                    String mime=name.endsWith(".js")?"application/javascript":name.endsWith(".css")?"text/css":name.endsWith(".ttf")?"font/ttf":name.endsWith(".webp")?"image/webp":"text/html";
                    try{return new WebResourceResponse(mime,mime.startsWith("text/")?"UTF-8":null,getAssets().open(name));}
                    catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                Uri u=r.getUrl();
                if(r.isForMainFrame() && r.hasGesture() && PAGE.equals(v.getUrl()) && "roomfolder".equals(u.getScheme())){
                    if("disconnect".equals(u.getHost()))setRoot("");
                    else try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                        .addFlags(READ|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION),32);}
                    catch(Exception ex){android.widget.Toast.makeText(MainActivity.this,"Folder picker unavailable",1).show();}
                    return true;
                }
                if(r.isForMainFrame() && "https".equals(u.getScheme()) && ("accounts.spotify.com".equals(u.getHost()) || "open.spotify.com".equals(u.getHost()))){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception e){android.widget.Toast.makeText(MainActivity.this,"Install a web browser to sign in",1).show();}
                }
                return true;
            }
            public void onPageFinished(WebView v,String url){ready=PAGE.equals(url); deliver();}
        });
        view.setWebChromeClient(new WebChromeClient(){
            public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(!PAGE.equals(w.getUrl()) || picker!=null)return false;
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
                picker=cb;
                try{startActivityForResult(pick,31);}
                catch(android.content.ActivityNotFoundException ex){picker=null;cb.onReceiveValue(null);}
                return true;
            }
            public void onPermissionRequest(PermissionRequest req){
                String[] resources=req.getResources();
                if(!HOST.equals(req.getOrigin().getHost())||!"https".equals(req.getOrigin().getScheme())||
                   resources.length!=1||pending!=null){req.deny();return;}
                String permission;
                if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0]))permission=Manifest.permission.CAMERA;
                else if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0]))permission=Manifest.permission.RECORD_AUDIO;
                else{req.deny();return;}
                if(checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED)req.grant(resources);
                else{pending=req;requestPermissions(new String[]{permission},7);}
            }
            public void onPermissionRequestCanceled(PermissionRequest r){if(pending==r)pending=null;}
        });
        receive(getIntent());view.loadUrl(PAGE);
    }
    public void onRequestPermissionsResult(int code,String[] p,int[] results){
        super.onRequestPermissionsResult(code,p,results);
        if(code==7 && pending!=null){
            if(results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED)pending.grant(pending.getResources());
            else pending.deny();
            pending=null;
        }
    }
    void receive(Intent i){
        Uri u=i.getData();
        if(u!=null && "roomdial-wall".equals(u.getScheme()) && "hue-callback".equals(u.getAuthority()) && u.isHierarchical()){hueCallback=u;deliver();return;}
        if(u!=null && "roomdial-wall".equals(u.getScheme()) && "callback".equals(u.getHost())){
            callback=u.getEncodedQuery();deliver();
        }
    }
    public void onNewIntent(Intent i){super.onNewIntent(i);receive(i);}
    void deliver(){if(ready && hueCallback!=null){cloud.callback(hueCallback);hueCallback=null;}if(ready && callback!=null){
        view.evaluateJavascript("window.completeLogin("+JSONObject.quote(callback)+")",null);callback=null;
    }}
    public void onWindowFocusChanged(boolean on){super.onWindowFocusChanged(on);if(on)bars();}
    public void onPause(){view.evaluateJavascript("window.pauseSelfie && window.pauseSelfie();window.releaseMic && window.releaseMic()",null);view.onPause();super.onPause();}
    public void onResume(){super.onResume();view.onResume();}
    public void onBackPressed(){view.evaluateJavascript("window.dashboardBack && window.dashboardBack()",null);}
    public void onDestroy(){if(picker!=null)picker.onReceiveValue(null);view.destroy();super.onDestroy();}
}
