package dev.roomdial.app;

import android.content.*;
import android.net.Uri;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import java.io.*;

public final class Photos {
    private final MainActivity activity;
    private byte[] awaiting;
    Photos(MainActivity a){activity=a;}
    private void notifyUser(String text){
        activity.runOnUiThread(()->Toast.makeText(activity,text,Toast.LENGTH_SHORT).show());
    }
    @JavascriptInterface public void save(String encoded){
        try{
            if(encoded.length()>2000000)throw new IOException();
            byte[] jpeg=android.util.Base64.decode(encoded,0);
            if(jpeg.length<4||jpeg[0]!=(byte)255||jpeg[1]!=(byte)216)throw new IOException();
            String name="RoomDial-"+System.currentTimeMillis()+".jpg";
            if(android.os.Build.VERSION.SDK_INT<29){
                activity.runOnUiThread(()->{
                    awaiting=jpeg;
                    try{activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("image/jpeg").putExtra(Intent.EXTRA_TITLE,name),19);}
                    catch(Exception e){awaiting=null;notifyUser("No file picker available");}
                });
                return;
            }
            new Thread(()->{
                ContentResolver resolver=activity.getContentResolver();
                Uri dest=null;
                try{
                    ContentValues values=new ContentValues();
                    values.put("_display_name",name);values.put("mime_type","image/jpeg");
                    values.put("relative_path","Pictures/RoomDial");values.put("is_pending",1);
                    dest=resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values);
                    if(dest==null)throw new IOException();
                    write(dest,jpeg);
                    values.clear();values.put("is_pending",0);
                    if(resolver.update(dest,values,null,null)==0)throw new IOException();
                    notifyUser("Saved in Pictures/RoomDial");
                }catch(Exception e){
                    if(dest!=null)try{resolver.delete(dest,null,null);}catch(Exception ignored){}
                    notifyUser("Could not save photo");
                }
            }).start();
        }catch(Exception e){notifyUser("Could not save photo");}
    }
    void picked(Uri uri){
        byte[] data=awaiting;awaiting=null;
        if(uri!=null&&data!=null&&"content".equals(uri.getScheme()))
            new Thread(()->{try{write(uri,data);notifyUser("Photo saved");}catch(Exception e){notifyUser("Could not save photo");}}).start();
    }
    private void write(Uri uri,byte[] data)throws IOException{
        try(OutputStream out=activity.getContentResolver().openOutputStream(uri)){out.write(data);}
    }
}
