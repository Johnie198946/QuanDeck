// Test data lives in this disposable renderer. No write reaches the online service.
export async function installTravelRenderer(page,key,shape,{publicTiles=false}={}){
    await page.exposeFunction('answerTrip',({noteId,requestId,revision,mode})=>(
      {mode,noteId,revision,requestId,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],shape,stats:[],raw:''}));
    await page.addInitScript(({key,publicTiles})=>{
      if(window.top!==window)return;
      let data;
      window.quandeckDesktop={
        bootstrap:async()=>{const {localDataSource}=await import('/src/data/repository.ts');data=localDataSource;return {}},
        getConnection:async()=>({baseUrl:'http://127.0.0.1:1',token:''}),
        onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:fn=>data.subscribe(fn),command:(name,args)=>data[name](...args),
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
        onNoteAnswerProgress:()=>()=>{},composeStudio:window.answerTrip,
        ...!publicTiles&&{googleNoteMapFrame:input=>window.mapFrame(input)},
        ...window.egoTrip&&{searchEgoNotePlaces:window.egoTrip},
        notePlaceGuide:async place=>({title:place.label,items:[],photos:[]}),
        noteDeviceLocation:async()=>({status:'denied'}),
        loadIdeaAlbum:async input=>({...input,photos:[]}),travelPicture:window.pictureTrip??(async()=>''),travelPlaces:window.searchTrip,
      };
    },{key,publicTiles});
}
