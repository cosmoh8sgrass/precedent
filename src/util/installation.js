import { getAppContext } from '@forge/api';

/**
 * Which site this call belongs to. One running copy of the app can serve several customers in
 * turn, so whatever it keeps in memory between calls has to be kept apart by this.
 */
export const installation = () => String(getAppContext().installationAri?.installationId);
