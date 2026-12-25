package dev.roomdial.app;
import org.json.*;

final class SceneControl {
    interface Transport { String send(String path,String body) throws Exception; }
    static final String PATH="/clip/v2/resource/scene";
    static void catalog(JSONObject result,Transport api){
        try {
            JSONArray scenes=new JSONObject(api.send(PATH,null)).getJSONArray("data");
            result.put("catalog",scenes);
        }catch(Exception unsupported){ /* Keep the v1 scene list on older bridges. */ }
    }
    static void apply(String payload,JSONObject result,Transport api,Transport group)throws Exception{
        JSONObject input=new JSONObject(payload);
        String rid=input.optString("dynamic");
        input.remove("dynamic");
        boolean dynamic=false;
        if(rid.matches("[0-9a-fA-F-]{36}")){
            try{
                String response=api.send(PATH+"/"+rid,"{\"recall\":{\"action\":\"dynamic_palette\"}}");
                JSONObject reply=new JSONObject(response);
                dynamic=reply.getJSONArray("errors").length()==0 && reply.getJSONArray("data").length()>0;
            }catch(Exception unsupported){ /* Normal scene fallback below. */ }
        }
        result.put("dynamic",dynamic);
        if(!dynamic){
            if(input.has("scene")){
                checked(group.send("",new JSONObject().put("scene",input.getString("scene")).toString()));
            }else{
                checked(group.send("",input.toString()));
                return;
            }
        }
        if(input.has("bri")){
            checked(group.send("",new JSONObject().put("bri",input.getInt("bri")).toString()));
        }
    }
    static void checked(String json)throws Exception{
        JSONArray rows=new JSONArray(json);
        if(rows.length()==0)throw new java.io.IOException();
        for(int i=0;i<rows.length();i++)rows.getJSONObject(i).get("success");
    }
}
