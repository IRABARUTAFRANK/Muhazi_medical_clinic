import type { PatientAccess } from '@/lib/api/privacy'

/** True when the privacy rules apply (a database from 0088 on). */
export const privacyOn = (access: PatientAccess | null | undefined): access is PatientAccess =>
  !!access && !access.legacy

/** 0257: the request card has something to say to someone who does not see the past records:
 *  they may ask now, or their request waits or was refused. */
export const requestOffered = (access: PatientAccess | null | undefined): access is PatientAccess =>
  privacyOn(access) &&
  access.via == null &&
  (access.canRequest ||
    access.request?.status === 'pending' ||
    access.request?.status === 'refused')

/** The privacy notice shows: something hidden, an access in force, or a request of mine. */
export const privacyNoticeShown = (
  access: PatientAccess | null | undefined,
): access is PatientAccess =>
  privacyOn(access) &&
  (access.hiddenVisits > 0 ||
    access.via === 'request' ||
    access.via === 'emergency' ||
    access.request?.status === 'pending')
