import 'server-only'
import { grantSetting } from './agent-grant-setting'

/**
 * Which connected agents may also use the website data (ADR-0105). Kept beside the phone
 * permission instead of inside it: agents approved before this existed were only given the phone.
 */
const websiteAccess = grantSetting('agent_website_access_v1')
export const listWebsiteAccess = websiteAccess.list
export const setWebsiteAccess = websiteAccess.set
