// Keep draft edits synchronous so closing the desktop window right after typing
// cannot outrun a pending write. Recover a draft opened by an older renderer.
export const reviewDrafts = {
  getItem(key:string): string | null {
    const current=localStorage.getItem(key);
    if(current!==null)return current;
    const previous=sessionStorage.getItem(key);
    if(previous!==null){
      localStorage.setItem(key,previous);
      sessionStorage.removeItem(key);
    }
    return previous;
  },
  setItem(key:string,value:string) {
    localStorage.setItem(key,value);
    sessionStorage.removeItem(key);
  },
  removeItem(key:string) {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  },
};

export function removeProjectReviewDrafts(projectId:string) {
  // Keys start with a JSON array; include the comma to preserve similarly named projects.
  const owner='['+JSON.stringify(projectId)+',';
  const prefixes=['quandeck.preview.review.v1.', 'quandeck.preview.review-reply.', 'quandeck.result-reply.'].map(prefix=>prefix+owner);
  for (const storage of [localStorage,sessionStorage]) {
    for(let i=storage.length-1;i>=0;i--){
      const key=storage.key(i);
      if(key && prefixes.some(prefix=>key.startsWith(prefix)))storage.removeItem(key);
    }
  }
}
