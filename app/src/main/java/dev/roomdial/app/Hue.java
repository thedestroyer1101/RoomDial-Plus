package dev.roomdial.app;

import android.content.SharedPreferences;
import android.webkit.JavascriptInterface;
import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.*;
import javax.net.ssl.*;
import org.json.*;

final class Hue {
    private final MainActivity activity;
    private final SharedPreferences prefs;
    Hue(MainActivity a) {
        activity=a;
        prefs=a.getSharedPreferences("bridge",0);
    }
    @JavascriptInterface public String address(){return prefs.getString("ip","");}
    private static String fingerprint(X509Certificate cert) throws Exception {
        return android.util.Base64.encodeToString(MessageDigest.getInstance("SHA-256")
            .digest(cert.getPublicKey().getEncoded()),android.util.Base64.NO_WRAP);
    }
    // Trust the manually selected local bridge on physical pairing, then pin its key.
    private String request(String ip,String pin,String path,String body) throws Exception {
        SSLContext tls=SSLContext.getInstance("TLS");
        tls.init(null,new TrustManager[]{new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] c,String s)throws CertificateException{throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] c,String s)throws CertificateException{
                try {
                    String hash=fingerprint(c[0]);
                    if(pin!=null && !pin.equals(hash)) throw new CertificateException();
                    currentKey=hash;
                }catch(Exception e){throw new CertificateException(e);}
            }
        }},null);
        HttpsURLConnection c=(HttpsURLConnection)new URL("https://"+ip+(path.startsWith("/clip/")?"":"/api")+path).openConnection();
        if(path.startsWith("/clip/"))c.setRequestProperty("hue-application-key",prefs.getString("key",""));
        c.setSSLSocketFactory(tls.getSocketFactory());
        c.setHostnameVerifier((host,session)->ip.equals(host));
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(3500);
        c.setReadTimeout(5000);
        try {
            if(body!=null){
                c.setRequestMethod(path.isEmpty()?"POST":"PUT");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=c.getOutputStream()){out.write(body.getBytes("UTF-8"));}
            }
            try(java.util.Scanner in=new java.util.Scanner(c.getInputStream(),"UTF-8")){return in.useDelimiter("\\A").next();}
        }finally{c.disconnect();}
    }
    private volatile String currentKey;
    @JavascriptInterface public void run(String op,String value,String payload){
        new Thread(()->execute(op,value,payload)).start();
    }
    private synchronized void execute(String op,String value,String payload){
        JSONObject result=new JSONObject();
        String error="Bridge unavailable. Check Wi-Fi, address and pairing.";
        try {
            if(op.equals("forget")) prefs.edit().clear().commit();
            else if(op.equals("pair")){
                error="Enter the Bridge’s private IPv4 address.";
                if(!value.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}") ||
                    !InetAddress.getByName(value).isSiteLocalAddress())throw new IOException();
                error="Cannot reach Bridge. Check its address and Wi-Fi.";
                JSONObject row=new JSONArray(request(value,null,"","{\"devicetype\":\"RoomDial#Android\"}")).getJSONObject(0);
                error="Press the Bridge button, then tap Pair within 30 seconds.";
                String key=row.getJSONObject("success").getString("username");
                prefs.edit().putString("ip",value).putString("pin",currentKey).putString("key",key).commit();
            }else{
                String ip=address(), pin=prefs.getString("pin",null);
                if(pin==null)throw new IOException();
                String base="/"+prefs.getString("key","")+"/";
                if(op.equals("set") && value.matches("[0-9]+")){
                    error="Bridge rejected the room command.";
                    SceneControl.apply(payload,result,(path,body)->request(ip,pin,path,body),
                        (path,body)->request(ip,pin,base+"groups/"+value+"/action",body));
                }else if(op.equals("read")){
                    String groups=request(ip,pin,base+"groups",null);
                    error="Check Hue access or pair again.";
                    result.put("groups",new JSONObject(groups));
                    if(value.equals("all"))result.put("scenes",new JSONObject(request(ip,pin,base+"scenes",null)));
                    if(value.equals("all"))SceneControl.catalog(result,(path,body)->request(ip,pin,path,body));
                    try {result.put("lights",new JSONObject(request(ip,pin,base+"lights",null)));}catch(Exception unavailable){ /* Group color fallback */ }
                }
            }
            error="";
        }catch(Exception ignored){}
        String js="window.hueReply("+JSONObject.quote(error)+","+result+")";
        activity.runOnUiThread(()->{if(!activity.isDestroyed())activity.view.evaluateJavascript(js,null);});
    }
}
