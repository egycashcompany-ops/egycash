// Public surface of «إعدادات الكارنيه» — the ID card's signer and its private signature. The HR
// manifest mounts the router under `/hr/id-card` and registers the file authorizer.
export { buildIdCardSettingsRouter } from './id-card-settings.routes';
export { hrIdCardSignatureFileAuthorizers } from './id-card-signature.files';
