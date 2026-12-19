export type RadialKey = 'mail'|'photos'|'notifications'|'messages'|'calendar'|'compose';
export type RadialOptions = {
 height?: string|number;
 reducedMotion?: boolean;
 labels?: Partial<Record<RadialKey,string>>;
};
export type RadialController = {
 host: HTMLDivElement;
 update(options:RadialOptions):void;
 setOpen(open:boolean,focus?:number):void;
 focus():void;
 destroy():void;
};
export function mountRadial(container:HTMLElement, options?:RadialOptions):RadialController;
