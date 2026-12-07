-- ===========================================================================
-- PERSONNEL EXPORT OPTIONS (2026-12-07)
-- ===========================================================================
-- WHY: QR's sweep, Saved settings = every display (6 Dec 2026), G1, QR's
-- choice (yes): five columns of the AutoCount HRMS download were typed in
-- the page (Is Company Partner 0, Leave Requires Replacement 0, Time
-- Attendance 0, Face Recognition 0, Is Active 1). HR chooses them in
-- Settings, AutoCount HRMS, with today's values preselected.
-- LAYERS (DESIGN.md §7): business figures (`personnel_settings`), read by
-- the download (`js/personnel.js`).
-- WHAT IT CHANGES
--   * `personnel_settings`: `company_partner` 0, `leave_replacement` 0,
--     `time_attendance` 0, `face_recognition` 0, `is_active` 1, seeded once
--     a key.
--   * `personnel_setting_spec`: the five, each 0 or 1.
-- ORDER: this file, then the pages (an older page never sends the keys).
-- SAFE TO RUN TWICE: on conflict do nothing; create or replace.
-- ROLLBACK: run `personnel_setting_spec` as PERSONNEL RECORDS
--   (2026-11-16-personnel-records.sql) states it, then
--   delete from public.personnel_settings where key in ('company_partner',
--   'leave_replacement', 'time_attendance', 'face_recognition', 'is_active');
-- ===========================================================================

insert into public.personnel_settings (key, value) values
  ('company_partner', '0'), ('leave_replacement', '0'), ('time_attendance', '0'),
  ('face_recognition', '0'), ('is_active', '1')
on conflict (key) do nothing;

create or replace function public.personnel_setting_spec()
returns jsonb
language sql immutable set search_path = public as $$
  select '{"payment_by":"Bank Transfer|Cash|Cheque","wages_type":"Monthly|Daily|Hourly|Piece Rate",
    "pay_frequency":"Monthly|Fortnightly",
    "epf_code":"5.5% & 6.5%|9% & RM5|11% & RM5|9% & 13%|5.5% & RM5|0% & 4%|11% & 13%",
    "socso_category":"Employment Injury Scheme and Invalidity (Category 1)|Employment Injury Scheme (Category 2)",
    "tax_status":"Resident|Non-Resident|Return Expert Program|Knowledge Worker (Iskandar)|Position of C Suite",
    "socso_status":"New Employee|Resigned|Pass Away|On SOCSO Medical Leave|On No-paid Leave",
    "entitlement_group":"*","calendar":"*","branch":"*","eclaim":"0|1","eleave":"0|1","pay_eis":"0|1","pay_hrdf":"0|1",
    "epf_borne":"0|1","socso_borne":"0|1","eis_borne":"0|1","tax_by_employer":"0|1","socso_eis_relief":"0|1",
    "skbbk_exempted":"0|1","company_partner":"0|1","leave_replacement":"0|1","time_attendance":"0|1",
    "face_recognition":"0|1","is_active":"0|1"}'::jsonb
$$;
revoke all on function public.personnel_setting_spec() from public, anon, authenticated;

select public.functions_tidy();
