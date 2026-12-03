// Push notifications only exist in the web version (the installed PWA). On a phone build these do nothing.
export const pushStatus = async () => 'unsupported';
export const enablePush = async () => 'unsupported';
export const disablePush = async () => {};
export const forgetPushDevice = async () => {};
