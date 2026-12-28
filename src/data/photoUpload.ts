import limits from '../../desktop/app/question-limits.json';
import type {PhotoFile} from './photoBrief';

export const photoAccept='image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif';
export const photoLimit=limits.photoCount;
export function checkPhotoSet(files:PhotoFile[]){
  if(!files.length||files.length>limits.photoCount)throw Error('一次可整理 1 至 '+limits.photoCount+' 张照片，请分批添加。');
  for(const file of files){
    if(!/^image\/(?:jpeg|png|gif|webp|heic|heif)$/iu.test(file.type))
      throw Error('「'+(file.name||'附件')+'」格式不支持，请选择 JPEG、PNG、WebP、GIF 或 HEIC 照片。');
    if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>limits.photoFileMegabytes*1024*1024)
      throw Error('「'+(file.name||'图片')+'」为空或超过 '+limits.photoFileMegabytes+' MB，请更换。');
  }
  if(files.reduce((sum,f)=>sum+f.size,0)>limits.photoMegabytes*1024*1024)
    throw Error('本次照片合计超过 '+limits.photoMegabytes+' MB，请分批添加。');
}
