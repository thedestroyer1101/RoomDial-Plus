package dev.roomdial.app;

import android.app.AlertDialog;
import android.content.*;
import android.net.Uri;
import android.security.keystore.*;
import android.util.Base64;
import android.view.WindowManager;
import android.widget.EditText;
import android.webkit.JavascriptInterface;
import java.io.*;
import java.net.URL;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

public final class Cloud {
    private static final String CLIENT="c134308e-3845-42dd-ae06-672348b73555";
    private static final String API="https://api.meethue.com";
    private final MainActivity app;
    private final SharedPreferences prefs;
    private String problem;
    Cloud(MainActivity a){
        app=a;
        prefs=a.getSharedPreferences("cloud",0);
    }
    private SecretKey key() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if(ks.containsAlias("HueCloud"))return (SecretKey)ks.getKey("HueCloud",null);
        KeyGenerator g=KeyGenerator.getInstance("AES","AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder("HueCloud",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return g.generateKey();
    }
    private static String b64(byte[] b){return Base64.encodeToString(b,Base64.NO_WRAP);}
    private void save(JSONObject data)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key());
        String box=b64(c.getIV())+"."+b64(c.doFinal(data.toString().getBytes("UTF-8")));
        if(!prefs.edit().putString("state",box).commit())throw new IOException();
    }
    private JSONObject load()throws Exception{
        String box=prefs.getString("state","");
        if(box.isEmpty())return new JSONObject();
        String[] parts=box.split("[.]");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],0)));
        return new JSONObject(new String(c.doFinal(Base64.decode(parts[1],0)),"UTF-8"));
    }
    @JavascriptInterface public boolean connected(){return prefs.getBoolean("connected",false);}
    @JavascriptInterface public void login(){
        app.runOnUiThread(()->{
            EditText input=new EditText(app);
            input.setInputType(129);
            input.setImportantForAutofill(8);
            input.setHint("Hue client secret");
            AlertDialog d=new AlertDialog.Builder(app).setTitle("Connect Hue Cloud")
                .setMessage("Enter your developer client secret on this phone. RoomDial encrypts it locally for automatic renewal. Only Philips Hue receives it.")
                .setView(input).setNegativeButton("Cancel",null)
                .setPositiveButton("Continue",(dialog,which)->{
                    String secret=input.getText().toString().trim();
                    input.setText("");
                    if(secret.isEmpty())return;
                    new Thread(()->begin(secret)).start();
                }).create();
            d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            d.show();
        });
    }
    private synchronized void begin(String secret){
        try {
            String nonce=UUID.randomUUID().toString();
            JSONObject d=load();
            String device=d.optString("device",UUID.randomUUID().toString().replace("-","").substring(0,16));
            save(d.put("device",device).put("pending",secret).put("nonce",nonce).put("start",System.currentTimeMillis()));
            Uri u=Uri.parse(API+"/v2/oauth2/authorize").buildUpon().appendQueryParameter("client_id",CLIENT)
                .appendQueryParameter("response_type","code").appendQueryParameter("appid","roomdial")
                .appendQueryParameter("deviceid",device).appendQueryParameter("devicename","RoomDial")
                .appendQueryParameter("state",nonce).build();
            app.runOnUiThread(()->{
                try{app.startActivity(new Intent(Intent.ACTION_VIEW,u));}
                catch(Exception e){reply("Install a browser to sign in.",new JSONObject());}
            });
        }catch(Exception e){reply("Cannot store credentials. Disconnect and retry.",new JSONObject());}
    }
    void callback(Uri u){new Thread(()->authorize(u)).start();}
    private synchronized void authorize(Uri u){
        problem="Sign-in expired or cancelled. Try again.";
        try {
            JSONObject d=load();
            if(!d.has("nonce")||!d.getString("nonce").equals(u.getQueryParameter("state")))throw new IOException();
            String secret=d.getString("pending");
            d.remove("nonce");d.remove("pending");save(d);
            String code=u.getQueryParameter("code");
            if(code==null||System.currentTimeMillis()-d.getLong("start")>600000)throw new IOException();
            JSONObject fresh=new JSONObject().put("device",d.getString("device")).put("secret",secret);
            tokens(fresh,code);
            prefs.edit().putBoolean("connected",true).commit();
            read(fresh,true);
        }catch(Exception e){reply(problem,new JSONObject());}
    }
    private static class Unauthorized extends IOException {private static final long serialVersionUID=1;}
    private String http(String path,String method,String auth,String body,String stage)throws Exception{
        return http(path,method,auth,body,stage,null);
    }
    private String http(String path,String method,String auth,String body,String stage,String user)throws Exception{
        problem=stage+" failed. Check internet access.";
        HttpsURLConnection c=(HttpsURLConnection)new URL(API+path).openConnection();
        c.setConnectTimeout(9000);c.setReadTimeout(12000);c.setInstanceFollowRedirects(false);
        c.setRequestMethod(method);c.setRequestProperty("Authorization",auth);
        if(user!=null)c.setRequestProperty("hue-application-key",user);
        c.setRequestProperty("Accept","application/json");
        try{
            if(body!=null){
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type",path.startsWith("/v2/")?"application/x-www-form-urlencoded":"application/json");
                try(OutputStream out=c.getOutputStream()){out.write(body.getBytes("UTF-8"));}
            }
            int status=c.getResponseCode();
            if(status/100!=2){
                problem=stage+" (HTTP "+status+"). "+(status==429?"Wait before retrying.":path.startsWith("/v2/")?"Check client secret and sign in again.":"Check remote access in the Hue app.");
                if(status==401)throw new Unauthorized();
                throw new IOException();
            }
            problem=stage+" returned an unexpected response.";
            try(java.util.Scanner s=new java.util.Scanner(c.getInputStream(),"UTF-8")){return s.useDelimiter("\\A").next();}
        }finally{c.disconnect();}
    }
    private void tokens(JSONObject d,String code)throws Exception{
        String form=code!=null?"grant_type=authorization_code&code="+Uri.encode(code):
            "grant_type=refresh_token&refresh_token="+Uri.encode(d.getString("refresh"));
        String auth="Basic "+b64((CLIENT+":"+d.getString("secret")).getBytes("UTF-8"));
        JSONObject t=new JSONObject(http("/v2/oauth2/token","POST",auth,form,code==null?"Session renewal":"Hue login"));
        d.put("access",t.getString("access_token"));
        if(t.has("refresh_token"))d.put("refresh",t.getString("refresh_token"));
        d.put("until",System.currentTimeMillis()+1000L*t.optLong("expires_in",3600)-60000);
        save(d);
    }
    private String bridge(JSONObject d,String path,String method,String body,String stage)throws Exception{
        if(System.currentTimeMillis()>=d.optLong("until"))tokens(d,null);
        try{return http("/bridge"+path,method,"Bearer "+d.getString("access"),body,stage);}
        catch(Unauthorized e){
            tokens(d,null);
            return http("/bridge"+path,method,"Bearer "+d.getString("access"),body,stage);
        }
    }
    private String clip(JSONObject d,String path,String body)throws Exception{
        if(System.currentTimeMillis()>=d.optLong("until"))tokens(d,null);
        return http("/route"+path,body==null?"GET":"PUT","Bearer "+d.getString("access"),body,"Dynamic scene",d.getString("user"));
    }
    private void read(JSONObject d,boolean all)throws Exception{
        if(!d.has("user")){
            problem="Link your Bridge to your Hue account first.";
            check(bridge(d,"/0/config","PUT","{\"linkbutton\":true}","Remote Bridge link"));
            JSONArray rows=new JSONArray(bridge(d,"","POST","{\"devicetype\":\"RoomDial#Android\"}","Bridge registration"));
            String user=rows.getJSONObject(0).getJSONObject("success").getString("username");
            save(d.put("user",user));
        }
        String base="/"+Uri.encode(d.getString("user"));
        JSONObject result=new JSONObject();
        result.put("groups",new JSONObject(bridge(d,base+"/groups","GET",null,"Rooms")));
        if(all)result.put("scenes",new JSONObject(bridge(d,base+"/scenes","GET",null,"Scenes")));
        if(all)SceneControl.catalog(result,(path,body)->clip(d,path,body));
        try {result.put("lights",new JSONObject(bridge(d,base+"/lights","GET",null,"Light colors")));}catch(Exception unavailable){ /* Group color fallback */ }
        reply("",result);
    }
    private void check(String body)throws Exception{
        JSONArray rows=new JSONArray(body);
        if(rows.length()==0)throw new IOException();
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            if(row.has("error")){
                problem="Hue error "+row.getJSONObject("error").optInt("type")+". Check account and Bridge access.";
                throw new IOException();
            }
            row.get("success");
        }
    }
    @JavascriptInterface public void run(String op,String value,String payload){
        new Thread(()->execute(op,value,payload)).start();
    }
    private synchronized void execute(String op,String value,String payload){
        problem="Sign in to Hue Cloud again.";
        try{
            if(op.equals("forget")){prefs.edit().clear().commit();reply("",new JSONObject());return;}
            JSONObject d=load();
            if(op.equals("read"))read(d,value.equals("all"));
            else if(op.equals("set")&&value.matches("[0-9]+")){
                JSONObject result=new JSONObject();
                SceneControl.apply(payload,result,(path,body)->clip(d,path,body),
                    (path,body)->bridge(d,"/"+Uri.encode(d.getString("user"))+"/groups/"+value+"/action","PUT",body,"Room command"));
                reply("",result);
            }
        }catch(Exception e){reply(problem,new JSONObject());}
    }
    private void reply(String error,JSONObject data){
        String js="window.cloudReply("+JSONObject.quote(error)+","+data+")";
        app.runOnUiThread(()->{if(!app.isDestroyed())app.view.evaluateJavascript(js,null);});
    }
}
