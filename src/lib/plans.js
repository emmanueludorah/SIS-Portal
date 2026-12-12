// Plans shown on the landing page and the Billing page (keep in step with PLANS and FEATURES in server/db.js)
export const PLAN_LIST = [
  {
    name: 'Basic', price: 900, badge: 'Results & records',
    desc: 'For schools that want results, report cards and records done properly, without gate scanning or the parent app.',
    features: ['Student, staff and class records', 'Excel bulk student import', 'Teacher score entry and result approvals', 'Report cards in your school colours', 'Early-years skill-rating report cards', 'Class register for form teachers', 'Student portal, calendar and promotion']
  },
  {
    name: 'Standard', price: 2000, popular: true, badge: 'Most popular',
    desc: 'Adds the gate, the parent app with free alerts and CBT exams that growing primary and secondary schools need.',
    features: ['Everything in Basic', 'Smart QR ID cards and gate scanner', 'Parent app with free alerts (no SMS cost)', 'CBT exams with tab-switch monitor', 'Parent profile links']
  },
  {
    name: 'Premium', price: 2500, badge: 'Safety & scale',
    desc: 'For nursery and primary schools that need child safety at home time, with support that answers first.',
    features: ['Everything in Standard', 'Safe pick-up with photo checks and pick-up cards', 'Parents set up pick-up in the app', 'Priority support desk']
  }
];

// Which screen needs which paid feature
export const SCREEN_FEATURE = { gate: 'gate', idcards: 'gate', cbt: 'cbt', notifications: 'alerts', pickup: 'pickup' };
export const FEATURE_INFO = {
  gate: ['Standard', 'QR ID cards and gate scanner', 'Print QR ID cards and scan them at the gate. Arrivals, late arrivals and departures are recorded in seconds.'],
  alerts: ['Standard', 'Parent alerts', 'Parents get an alert in the parent app (or an SMS or email) the moment their child arrives, is late, leaves or is absent.'],
  parentApp: ['Standard', 'Parent app', 'Every family gets the school’s own app on their phone: free alerts when children arrive and leave, results, the school calendar and safe pick-up. No SMS cost.'],
  cbt: ['Standard', 'CBT exams', 'Question banks, timed exams with autosave and tab-switch warnings. Objective questions mark themselves.'],
  parentLinks: ['Standard', 'Parent profile links', 'Send each parent a private link to add their child’s photo and details from their phone.'],
  pickup: ['Premium', 'Safe pick-up', 'Parents choose who can collect their child. Staff check the photo before releasing, and the parent gets an alert straight away.'],
  priority: ['Premium', 'Priority support', 'Your support requests are answered first.']
};
export const canUse = (data, k) => !data || !Array.isArray(data.features) || data.features.includes(k);
