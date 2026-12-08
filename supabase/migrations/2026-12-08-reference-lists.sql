-- ===========================================================================
-- REFERENCE LISTS: BANKS, COUNTRIES, EMPLOYMENT TYPES (2026-12-08)
-- ===========================================================================
-- WHY: audit release 6 (QR, 8 Dec 2026, the audit's release order): one
-- 19-bank list was typed four times in the pages and twice in functions, a
-- different 52-bank payroll list was typed in personnel.js and kept as free
-- text, a 250-country list was typed in personnel.js, and an employment type
-- had three vocabularies (hiring's permanent/contract/intern/part_time,
-- AutoCount's six employee statuses, and the mapping typed in
-- `hiring_make_colleague`). One list each, in the database, linked by id.
-- LAYERS (DESIGN.md §7): identity (a bank and an employment type by uuid, a
-- country by its ISO 3166-1 alpha-2 code) and content (the words each list
-- holds; the pages read them, never type them).
-- WHAT IT CHANGES
--   * `countries` (code, AutoCount's name, sort): the 250 rows personnel.js
--     typed, keyed by ISO code.
--   * `banks` (id, word, country, payroll_name, sort, payroll_sort, active):
--     `word` is the payout word a supplier or a creator's set keeps, exactly
--     as stored before ('Maybank', '[SG] OCBC'); `payroll_name` AutoCount's
--     payroll word; the 13 Malaysian payout banks are paired with theirs,
--     the 6 Singapore banks are payouts alone, 39 rows are payroll alone.
--   * `employment_types` (id, key, name, candidate_word, doc_word,
--     doc_mark, ac_status, ac_type, offered, needs_end, statutory, sort,
--     active): the four offered at hiring and AutoCount's Management and
--     Others; `ac_status` is AutoCount's employee status, `ac_type` the
--     employee type it usually takes (FT, PT, CT stay AutoCount's own codes).
--   * Each table: RLS on, no policy, no grant; read by `reference_lists()`
--     (every page, the supplier form, a creator's page and /careers/
--     included: the lists hold nothing personal), joins `open_to_anon`.
--   * `suppliers.bank_id`, `creator_pay_requests.bank_id` (on delete
--     restrict), stamped from the bank's word by `bank_id_stamp` on every
--     write, so an open tab sending the word keeps working; backfilled.
--     The bank stays as sensitive as before: both tables keep no grant.
--   * `personnel_records.employment_type_id` (on delete restrict), stamped
--     from `employee_status` by `personnel_employment_stamp`; the typed
--     check on `employee_status` is dropped for the list's.
--   * `personnel_fields`: Nationality, Country and the next of kin's
--     Country are `l:country` (kept as the ISO code), Bank `l:bank` (kept
--     as the bank's id); `personnel_clean` (now stable) takes a list's key
--     or, from an older tab, its name, and keeps the key.
--   * `creator_pay_check`, `supplier_values_check`, `personnel_terms_set`,
--     `hiring_doc_terms` (now stable: the type's words are kept with the
--     document's terms as `type_name`, `type_word`, `type_doc`,
--     `type_mark`, `statutory`) and `hiring_make_colleague` read the lists.
-- LIVE DATA (8 Dec): every stored bank word is in the list (suppliers CIMB,
-- OCBC; creators' sets CIMB, Maybank, Public Bank, UOB); no personnel bank,
-- nationality or country filled; no hiring document.
-- ORDER: 2026-10-07-function-hygiene.sql (`reference_lists` joins
-- `open_to_anon`), this file, then the pages. An open tab keeps its typed
-- lists until it reloads; every word it sends is still taken. Safe to run
-- twice: tables and columns if not exists, seeds only into an empty table.
-- ROLLBACK: restate the seven functions from schema.sql as it stood before
-- this file; drop trigger suppliers_bank_id, creator_pay_requests_bank_id,
-- personnel_records_employment; drop function bank_id_stamp(),
-- personnel_employment_stamp(), reference_lists(); alter table suppliers,
-- creator_pay_requests drop column bank_id; personnel_records drop column
-- employment_type_id; re-add personnel_records_employee_status_check; drop
-- table employment_types, banks, countries. A personnel record saved
-- meanwhile keeps an ISO code or a bank id in its answers: map them back
-- with the two tables before dropping them.

create table if not exists public.countries (
  code  text primary key check (code ~ '^[A-Z]{2}$'),
  name  text not null unique,
  sort  integer not null default 0
);
alter table public.countries enable row level security;
revoke all on table public.countries from public, anon, authenticated;

create table if not exists public.banks (
  id            uuid primary key default gen_random_uuid(),
  word          text unique,
  country       text not null references public.countries(code) on delete restrict,
  payroll_name  text unique,
  sort          integer not null default 0,
  payroll_sort  integer,
  active        boolean not null default true,
  check (word is not null or payroll_name is not null)
);
alter table public.banks enable row level security;
revoke all on table public.banks from public, anon, authenticated;

create table if not exists public.employment_types (
  id              uuid primary key default gen_random_uuid(),
  key             text not null unique check (key ~ '^[a-z_]{2,30}$'),
  name            text not null,
  candidate_word  text,
  doc_word        text,
  doc_mark        text,
  ac_status       text not null unique,
  ac_type         text not null check (ac_type in ('FT', 'PT', 'CT')),
  offered         boolean not null default false,
  needs_end       boolean not null default false,
  statutory       boolean not null default true,
  sort            integer not null default 0,
  active          boolean not null default true
);
alter table public.employment_types enable row level security;
revoke all on table public.employment_types from public, anon, authenticated;

-- Seeds: a first run only, into an empty table.
insert into public.countries (code, name, sort)
select * from (values
  ('AF', 'Afghanistan', 1),
  ('AX', 'Aland Islands', 2),
  ('AL', 'Albania', 3),
  ('DZ', 'Algeria', 4),
  ('AS', 'American Samoa', 5),
  ('AD', 'Andorra', 6),
  ('AO', 'Angola', 7),
  ('AI', 'Anguilla', 8),
  ('AQ', 'Antarctica', 9),
  ('AG', 'Antigua And Barbuda', 10),
  ('AR', 'Argentina', 11),
  ('AM', 'Armenia', 12),
  ('AW', 'Aruba', 13),
  ('AU', 'Australia', 14),
  ('AT', 'Austria', 15),
  ('AZ', 'Azerbaijan', 16),
  ('BS', 'Bahamas The', 17),
  ('BH', 'Bahrain', 18),
  ('BD', 'Bangladesh', 19),
  ('BB', 'Barbados', 20),
  ('BY', 'Belarus', 21),
  ('BE', 'Belgium', 22),
  ('BZ', 'Belize', 23),
  ('DY', 'Benin', 24),
  ('BM', 'Bermuda', 25),
  ('BT', 'Bhutan', 26),
  ('BO', 'Bolivia', 27),
  ('BQ', 'Bonaire, Sint Eustatius and Saba', 28),
  ('BA', 'Bosnia and Herzegovina', 29),
  ('BW', 'Botswana', 30),
  ('BV', 'Bouvet Island', 31),
  ('BR', 'Brazil', 32),
  ('IO', 'British Indian Ocean Territory', 33),
  ('BN', 'Brunei', 34),
  ('BG', 'Bulgaria', 35),
  ('HV', 'Burkina Faso', 36),
  ('BI', 'Burundi', 37),
  ('KH', 'Cambodia', 38),
  ('CM', 'Cameroon', 39),
  ('CA', 'Canada', 40),
  ('CV', 'Cape Verde', 41),
  ('KY', 'Cayman Islands', 42),
  ('CF', 'Central African Republic', 43),
  ('TD', 'Chad', 44),
  ('CL', 'Chile', 45),
  ('CN', 'China', 46),
  ('CX', 'Christmas Island', 47),
  ('CC', 'Cocos (Keeling) Islands', 48),
  ('CO', 'Colombia', 49),
  ('KM', 'Comoros', 50),
  ('CG', 'Congo', 51),
  ('CD', 'Congo The Democratic Republic Of The', 52),
  ('CK', 'Cook Islands', 53),
  ('CR', 'Costa Rica', 54),
  ('CI', 'Cote D''Ivoire (Ivory Coast)', 55),
  ('HR', 'Croatia (Hrvatska)', 56),
  ('CU', 'Cuba', 57),
  ('CW', 'Curaçao', 58),
  ('CY', 'Cyprus', 59),
  ('CZ', 'Czech Republic', 60),
  ('DK', 'Denmark', 61),
  ('DJ', 'Djibouti', 62),
  ('DM', 'Dominica', 63),
  ('DO', 'Dominican Republic', 64),
  ('TL', 'East Timor', 65),
  ('EC', 'Ecuador', 66),
  ('EG', 'Egypt', 67),
  ('SV', 'El Salvador', 68),
  ('GQ', 'Equatorial Guinea', 69),
  ('ER', 'Eritrea', 70),
  ('EE', 'Estonia', 71),
  ('ET', 'Ethiopia', 72),
  ('FK', 'Falkland Islands', 73),
  ('FO', 'Faroe Islands', 74),
  ('FJ', 'Fiji Islands', 75),
  ('FI', 'Finland', 76),
  ('FX', 'France', 77),
  ('GF', 'French Guiana', 78),
  ('PF', 'French Polynesia', 79),
  ('TF', 'French Southern Territories', 80),
  ('GA', 'Gabon', 81),
  ('GM', 'Gambia The', 82),
  ('GE', 'Georgia', 83),
  ('DE', 'Germany', 84),
  ('GH', 'Ghana', 85),
  ('GI', 'Gibraltar', 86),
  ('GR', 'Greece', 87),
  ('GL', 'Greenland', 88),
  ('GD', 'Grenada', 89),
  ('GP', 'Guadeloupe', 90),
  ('GU', 'Guam', 91),
  ('GT', 'Guatemala', 92),
  ('GG', 'Guernsey and Alderney', 93),
  ('GN', 'Guinea', 94),
  ('GW', 'Guinea-Bissau', 95),
  ('GY', 'Guyana', 96),
  ('HT', 'Haiti', 97),
  ('HM', 'Heard Island and McDonald Islands', 98),
  ('HN', 'Honduras', 99),
  ('HK', 'Hong Kong S.A.R.', 100),
  ('HU', 'Hungary', 101),
  ('IS', 'Iceland', 102),
  ('IN', 'India', 103),
  ('ID', 'Indonesia', 104),
  ('IR', 'Iran', 105),
  ('IQ', 'Iraq', 106),
  ('IE', 'Ireland', 107),
  ('IL', 'Israel', 108),
  ('IT', 'Italy', 109),
  ('JM', 'Jamaica', 110),
  ('JP', 'Japan', 111),
  ('JE', 'Jersey', 112),
  ('JO', 'Jordan', 113),
  ('KZ', 'Kazakhstan', 114),
  ('KE', 'Kenya', 115),
  ('KI', 'Kiribati', 116),
  ('KP', 'Korea North', 117),
  ('KR', 'Korea South', 118),
  ('XK', 'Kosovo', 119),
  ('KW', 'Kuwait', 120),
  ('KG', 'Kyrgyzstan', 121),
  ('LA', 'Laos', 122),
  ('LV', 'Latvia', 123),
  ('LB', 'Lebanon', 124),
  ('LS', 'Lesotho', 125),
  ('LR', 'Liberia', 126),
  ('LY', 'Libya', 127),
  ('LI', 'Liechtenstein', 128),
  ('LT', 'Lithuania', 129),
  ('LU', 'Luxembourg', 130),
  ('MO', 'Macau S.A.R.', 131),
  ('MK', 'Macedonia', 132),
  ('MG', 'Madagascar', 133),
  ('MW', 'Malawi', 134),
  ('MY', 'Malaysia', 135),
  ('MV', 'Maldives', 136),
  ('ML', 'Mali', 137),
  ('MT', 'Malta', 138),
  ('IM', 'Man (Isle of)', 139),
  ('MH', 'Marshall Islands', 140),
  ('MQ', 'Martinique', 141),
  ('MR', 'Mauritania', 142),
  ('MU', 'Mauritius', 143),
  ('YT', 'Mayotte', 144),
  ('MX', 'Mexico', 145),
  ('FM', 'Micronesia', 146),
  ('MD', 'Moldova', 147),
  ('MC', 'Monaco', 148),
  ('MN', 'Mongolia', 149),
  ('ME', 'Montenegro', 150),
  ('MS', 'Montserrat', 151),
  ('MA', 'Morocco', 152),
  ('MZ', 'Mozambique', 153),
  ('MM', 'Myanmar', 154),
  ('NA', 'Namibia', 155),
  ('NR', 'Nauru', 156),
  ('NP', 'Nepal', 157),
  ('NL', 'Netherlands The', 158),
  ('NC', 'New Caledonia', 159),
  ('NZ', 'New Zealand', 160),
  ('NI', 'Nicaragua', 161),
  ('NE', 'Niger', 162),
  ('NG', 'Nigeria', 163),
  ('NU', 'Niue', 164),
  ('NF', 'Norfolk Island', 165),
  ('MP', 'Northern Mariana Islands', 166),
  ('NO', 'Norway', 167),
  ('OM', 'Oman', 168),
  ('PK', 'Pakistan', 169),
  ('PW', 'Palau', 170),
  ('PS', 'Palestinian Territory Occupied', 171),
  ('PA', 'Panama', 172),
  ('PG', 'Papua new Guinea', 173),
  ('PY', 'Paraguay', 174),
  ('PE', 'Peru', 175),
  ('PH', 'Philippines', 176),
  ('PN', 'Pitcairn Island', 177),
  ('PL', 'Poland', 178),
  ('PT', 'Portugal', 179),
  ('PR', 'Puerto Rico', 180),
  ('QA', 'Qatar', 181),
  ('RE', 'Reunion', 182),
  ('RO', 'Romania', 183),
  ('SU', 'Russia', 184),
  ('RW', 'Rwanda', 185),
  ('SH', 'Saint Helena', 186),
  ('KN', 'Saint Kitts And Nevis', 187),
  ('LC', 'Saint Lucia', 188),
  ('PM', 'Saint Pierre and Miquelon', 189),
  ('VC', 'Saint Vincent And The Grenadines', 190),
  ('BL', 'Saint-Barthelemy', 191),
  ('MF', 'Saint-Martin (French part)', 192),
  ('WS', 'Samoa', 193),
  ('SM', 'San Marino', 194),
  ('ST', 'Sao Tome and Principe', 195),
  ('SA', 'Saudi Arabia', 196),
  ('SN', 'Senegal', 197),
  ('YU', 'Serbia', 198),
  ('SC', 'Seychelles', 199),
  ('SL', 'Sierra Leone', 200),
  ('SG', 'Singapore', 201),
  ('SX', 'Sint Maarten (Dutch part)', 202),
  ('SK', 'Slovakia', 203),
  ('SI', 'Slovenia', 204),
  ('SB', 'Solomon Islands', 205),
  ('SO', 'Somalia', 206),
  ('ZA', 'South Africa', 207),
  ('GS', 'South Georgia', 208),
  ('SS', 'South Sudan', 209),
  ('ES', 'Spain', 210),
  ('LK', 'Sri Lanka', 211),
  ('SD', 'Sudan', 212),
  ('SR', 'Suriname', 213),
  ('SJ', 'Svalbard And Jan Mayen Islands', 214),
  ('SZ', 'Swaziland', 215),
  ('SE', 'Sweden', 216),
  ('CH', 'Switzerland', 217),
  ('SY', 'Syria', 218),
  ('TW', 'Taiwan', 219),
  ('TJ', 'Tajikistan', 220),
  ('TZ', 'Tanzania', 221),
  ('TH', 'Thailand', 222),
  ('TG', 'Togo', 223),
  ('TK', 'Tokelau', 224),
  ('TO', 'Tonga', 225),
  ('TT', 'Trinidad And Tobago', 226),
  ('TN', 'Tunisia', 227),
  ('TR', 'Turkey', 228),
  ('TM', 'Turkmenistan', 229),
  ('TC', 'Turks And Caicos Islands', 230),
  ('TV', 'Tuvalu', 231),
  ('UG', 'Uganda', 232),
  ('UA', 'Ukraine', 233),
  ('AE', 'United Arab Emirates', 234),
  ('UK', 'United Kingdom', 235),
  ('US', 'United States', 236),
  ('UM', 'United States Minor Outlying Islands', 237),
  ('UY', 'Uruguay', 238),
  ('UZ', 'Uzbekistan', 239),
  ('VU', 'Vanuatu', 240),
  ('VA', 'Vatican City State (Holy See)', 241),
  ('VE', 'Venezuela', 242),
  ('VN', 'Vietnam', 243),
  ('VG', 'Virgin Islands (British)', 244),
  ('VI', 'Virgin Islands (US)', 245),
  ('WF', 'Wallis And Futuna Islands', 246),
  ('EH', 'Western Sahara', 247),
  ('YE', 'Yemen', 248),
  ('ZM', 'Zambia', 249),
  ('ZW', 'Zimbabwe', 250)
) v(code, name, sort)
where not exists (select 1 from public.countries);

insert into public.banks (word, country, payroll_name, sort, payroll_sort)
select * from (values
  ('Maybank', 'MY', 'Malayan Banking Berhad', 1, 22),
  ('CIMB', 'MY', 'CIMB Bank Berhad', 2, 13),
  ('Hong Leong Bank', 'MY', 'Hong Leong Bank Bhd', 3, 17),
  ('RHB', 'MY', 'RHB Bank Berhad', 4, 26),
  ('BSN', 'MY', 'Bank Simpanan Nasional Berhad', 5, 9),
  ('UOB', 'MY', 'United Overseas Bank (M) Bhd', 6, 30),
  ('OCBC', 'MY', 'OCBC Bank Berhad', 7, 24),
  ('AmBank', 'MY', 'Arab-Malaysian Bank Berhad', 8, 1),
  ('Bank Islam', 'MY', 'Bank Islam Malaysia Berhad', 9, 7),
  ('Public Bank', 'MY', 'Public Bank Bhd / Public Finance', 10, 25),
  ('Alliance Bank', 'MY', 'Alliance Bank Berhad', 11, 2),
  ('Standard Chartered Bank', 'MY', 'Standard Chartered Bank Bhd', 12, 27),
  ('Touch N Go Digital', 'MY', 'Touch ''n Go', 13, 45),
  ('[SG] DBS/POSB', 'SG', null, 14, null),
  ('[SG] OCBC', 'SG', null, 15, null),
  ('[SG] UOB', 'SG', null, 16, null),
  ('[SG] CIMB', 'SG', null, 17, null),
  ('[SG] Maybank', 'SG', null, 18, null),
  ('[SG] Bank of China', 'SG', null, 19, null),
  (null, 'MY', 'Al-Rajhi Banking and Investment Corporation (M) Bhd', 20, 3),
  (null, 'MY', 'Affin Bank Berhad', 21, 4),
  (null, 'MY', 'Agro Bank', 22, 5),
  (null, 'MY', 'Bank Muamalat Malaysia Berhad', 23, 6),
  (null, 'MY', 'Bank Kerjasama Rakyat Berhad', 24, 8),
  (null, 'MY', 'Bank of America Malaysia Berhad', 25, 10),
  (null, 'MY', 'Bank of Tokyo-Mitsubishi UFJ (Malaysia) Berhad', 26, 11),
  (null, 'MY', 'BNP Paribas (M) Bhd / BNP Paribas (M) Bhd (Islamic)', 27, 12),
  (null, 'MY', 'Citibank', 28, 14),
  (null, 'MY', 'Deutsche Bank (M) Bhd', 29, 15),
  (null, 'MY', 'Eon Bank Berhad/ Eon Finance Berhad', 30, 16),
  (null, 'MY', 'HSBC Bank Berhad', 31, 18),
  (null, 'MY', 'Indust & Comm Bank of China (M) Berhad', 32, 19),
  (null, 'MY', 'JP Morgan Chase Bank Berhad', 33, 20),
  (null, 'MY', 'Kuwait Finance House Malaysia Berhad', 34, 21),
  (null, 'MY', 'Mizuho Bank (M) Berhad', 35, 23),
  (null, 'MY', 'Sumitomo Mitsui Banking Corporation (M) Bhd', 36, 28),
  (null, 'MY', 'The Royal Bank of Scotland Bhd', 37, 29),
  (null, 'MY', 'Affin Islamic Bank Berhad', 38, 31),
  (null, 'MY', 'Alliance Islamic Bank Berhad', 39, 32),
  (null, 'MY', 'CIMB Islamic Bank', 40, 33),
  (null, 'MY', 'Hong Leong Islamic Bank Bhd', 41, 34),
  (null, 'MY', 'MayBank Islamic Berhad', 42, 35),
  (null, 'MY', 'OCBC AL-AMIN Bank Berhad', 43, 36),
  (null, 'MY', 'RHB Islamic Bank Berhad', 44, 37),
  (null, 'MY', 'Public Islamic Bank Bhd', 45, 38),
  (null, 'MY', 'Bank Of China (M) Bhd', 46, 39),
  (null, 'MY', 'AmBank Islamic Berhad', 47, 40),
  (null, 'MY', 'HSBC Amanah Malaysia Berhad', 48, 41),
  (null, 'MY', 'Standard Chartered SAADIQ Berhad', 49, 42),
  (null, 'MY', 'Merchantrade Asia Sdn Bhd', 50, 43),
  (null, 'MY', 'GX Bank Berhad', 51, 44),
  (null, 'MY', 'MBSB Bank Berhad', 52, 46),
  (null, 'MY', 'BigPay', 53, 47),
  (null, 'MY', 'Boost', 54, 48),
  (null, 'MY', 'Aeon Bank', 55, 49),
  (null, 'MY', 'Boost Bank', 56, 50),
  (null, 'MY', 'RYT BANK BHD', 57, 51),
  (null, 'MY', 'China Construction Bank (Malaysia) Berhad', 58, 52)
) v(word, country, payroll_name, sort, payroll_sort)
where not exists (select 1 from public.banks);

insert into public.employment_types (key, name, candidate_word, doc_word, doc_mark, ac_status, ac_type, offered, needs_end, statutory, sort)
select * from (values
  ('permanent', 'Permanent', 'Permanent, full-time', 'Permanent | Regular | Full-Time', 'FULL-TIME', 'Permanent', 'FT', true, false, true, 1),
  ('contract', 'Contract', 'Contract, full-time', 'Contract | Full-Time', 'CONTRACT', 'Contract', 'CT', true, true, true, 2),
  ('intern', 'Internship', 'Internship', 'Internship', 'INTERNSHIP', 'Interns', 'CT', true, true, false, 3),
  ('part_time', 'Part-time', 'Part-time', 'Part-Time', 'PART-TIME', 'Part time', 'PT', true, false, false, 4),
  ('management', 'Management', null, null, null, 'Management of the organization', 'FT', false, false, true, 5),
  ('other', 'Others', null, null, null, 'Others', 'CT', false, false, true, 6)
) v(key, name, candidate_word, doc_word, doc_mark, ac_status, ac_type, offered, needs_end, statutory, sort)
where not exists (select 1 from public.employment_types);

/* The three lists as every page reads them: nothing personal, so the
   signed-out pages (the supplier form, a creator's page, /careers/) read
   them too. A bank's payout word only where it has one. */
create or replace function public.reference_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'banks', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'word', b.word, 'country', b.country,
                         'payroll_name', b.payroll_name, 'payroll_sort', b.payroll_sort) order by b.sort)
                         from public.banks b where b.active), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name) order by c.sort)
                             from public.countries c), '[]'::jsonb),
    'employment_types', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'key', e.key, 'name', e.name,
                                    'candidate_word', e.candidate_word, 'ac_status', e.ac_status, 'ac_type', e.ac_type,
                                    'offered', e.offered, 'needs_end', e.needs_end) order by e.sort)
                                    from public.employment_types e where e.active), '[]'::jsonb))
$$;
revoke all on function public.reference_lists() from public;
grant execute on function public.reference_lists() to anon, authenticated;

-- A bank kept by its word links to its row on every write.
alter table public.suppliers add column if not exists bank_id uuid references public.banks(id) on delete restrict;
alter table public.creator_pay_requests add column if not exists bank_id uuid references public.banks(id) on delete restrict;

create or replace function public.bank_id_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'suppliers' then
    new.bank_id := (select b.id from public.banks b where b.word = new.bank_name);
  else
    new.bank_id := (select b.id from public.banks b where b.word = new.bank);
  end if;
  return new;
end $$;
revoke all on function public.bank_id_stamp() from public, anon, authenticated;

drop trigger if exists suppliers_bank_id on public.suppliers;
create trigger suppliers_bank_id before insert or update on public.suppliers
  for each row execute function public.bank_id_stamp();
drop trigger if exists creator_pay_requests_bank_id on public.creator_pay_requests;
create trigger creator_pay_requests_bank_id before insert or update on public.creator_pay_requests
  for each row execute function public.bank_id_stamp();

update public.suppliers s set bank_id = b.id from public.banks b
 where b.word = s.bank_name and s.bank_id is distinct from b.id;
update public.creator_pay_requests r set bank_id = b.id from public.banks b
 where b.word = r.bank and r.bank_id is distinct from b.id;

-- An employee status links to its employment type.
alter table public.personnel_records add column if not exists employment_type_id uuid
  references public.employment_types(id) on delete restrict;
alter table public.personnel_records drop constraint if exists personnel_records_employee_status_check;

create or replace function public.personnel_employment_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.employment_type_id := (select e.id from public.employment_types e where e.ac_status = new.employee_status);
  if new.employee_status is not null and new.employment_type_id is null then
    raise exception 'bad-status' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.personnel_employment_stamp() from public, anon, authenticated;

drop trigger if exists personnel_records_employment on public.personnel_records;
create trigger personnel_records_employment before insert or update on public.personnel_records
  for each row execute function public.personnel_employment_stamp();

update public.personnel_records p set employment_type_id = e.id from public.employment_types e
 where e.ac_status = p.employee_status and p.employment_type_id is distinct from e.id;

create or replace function public.personnel_fields()
returns jsonb
language sql immutable set search_path = public as $$
  select '{"full_name":["t:100","Full Name as per NRIC",1],"other_name":["t:60","Other name or Chinese name",0],"gender":["e:Male|Female","Gender",1],"birth_date":["d","Date of birth",1],"nationality":["l:country","Nationality",1],"nric":["t:20","NRIC Number",0],"old_ic":["t:15","Old IC Number",0],"passport":["t:20","Passport Number",0],"passport_expiry":["d","Passport expiry date",0],"immigration_no":["t:25","Immigration Number",0],"permit_expiry":["d","Working Permit expiry date",0],"race":["e:Malay|Chinese|Indian","Race",0],"religion":["e:Islam|Buddhist|Hindu|Christian","Religion",0],"disabled":["b","Person with disability",0],"address1":["t:120","Address line 1",1],"address2":["t:120","Address line 2",0],"postcode":["t:10","Postal code",1],"city":["t:50","City",1],"state":["e:Johor|Kedah|Kelantan|Malacca|Negeri Sembilan|Others|Pahang|Penang|Perak|Perlis|Sabah|Sarawak|Selangor|Terengganu|Wilayah Persekutuan Kuala Lumpur|Wilayah Persekutuan Labuan|Wilayah Persekutuan Putrajaya","State",1],"country":["l:country","Country",1],"email":["t:120","Email",1],"mobile":["t:25","Mobile or WhatsApp",1],"marital":["e:Single|Married|Divorced|Widowed","Marital status",1],"spouse_name":["t:60","Spouse name",0],"spouse_working":["b","Spouse working",0],"spouse_ic":["t:20","Spouse NRIC Number",0],"spouse_tax":["t:20","Spouse Income Tax Number",0],"spouse_phone":["t:25","Spouse mobile",0],"spouse_disabled":["b","Spouse with disability",0],"children_relief":["i:0:30","Children claimed for tax relief",0],"kin_name":["t:60","Name as per NRIC",1],"kin_relation":["e:Spouse|Child|Parent|Sibling","Relationship",1],"kin_mobile":["t:25","Mobile or WhatsApp",1],"kin_address1":["t:120","Address line 1",0],"kin_address2":["t:120","Address line 2",0],"kin_postcode":["t:10","Postal code",0],"kin_city":["t:50","City",0],"kin_state":["t:50","State",0],"kin_country":["l:country","Country",0],"bank":["l:bank","Bank",1],"bank_account":["t:30","Account number",1],"bank_holder":["t:60","Account holder name",1],"epf_no":["t:20","EPF Number",0],"socso_no":["t:12","SOCSO Number",0],"tax_no":["t:20","Income Tax Number",0],"edu_primary_school":["t:100","Primary: school",0],"edu_primary_from":["y","Primary: from",0],"edu_primary_to":["y","Primary: to",0],"edu_primary_qual":["t:100","Primary: highest qualification",0],"edu_primary_results":["t:60","Primary: results",0],"edu_secondary_school":["t:100","Secondary: school",0],"edu_secondary_from":["y","Secondary: from",0],"edu_secondary_to":["y","Secondary: to",0],"edu_secondary_qual":["t:100","Secondary: highest qualification",0],"edu_secondary_results":["t:60","Secondary: results",0],"edu_college_school":["t:100","College or Pre-U: school",0],"edu_college_from":["y","College or Pre-U: from",0],"edu_college_to":["y","College or Pre-U: to",0],"edu_college_qual":["t:100","College or Pre-U: highest qualification",0],"edu_college_results":["t:60","College or Pre-U: results",0],"edu_university_school":["t:100","University: school",0],"edu_university_from":["y","University: from",0],"edu_university_to":["y","University: to",0],"edu_university_qual":["t:100","University: highest qualification",0],"edu_university_results":["t:60","University: results",0],"edu_professional_school":["t:100","Professional: school",0],"edu_professional_from":["y","Professional: from",0],"edu_professional_to":["y","Professional: to",0],"edu_professional_qual":["t:100","Professional: highest qualification",0],"edu_professional_results":["t:60","Professional: results",0],"training_1_course":["t:100","Training 1: type of course",0],"training_1_institution":["t:100","Training 1: institution",0],"training_1_qual":["t:100","Training 1: qualification",0],"training_1_year":["y","Training 1: year",0],"training_2_course":["t:100","Training 2: type of course",0],"training_2_institution":["t:100","Training 2: institution",0],"training_2_qual":["t:100","Training 2: qualification",0],"training_2_year":["y","Training 2: year",0],"training_3_course":["t:100","Training 3: type of course",0],"training_3_institution":["t:100","Training 3: institution",0],"training_3_qual":["t:100","Training 3: qualification",0],"training_3_year":["y","Training 3: year",0],"lang_en_spoken":["e:Excellent|Good|Fair|Poor","English: spoken",0],"lang_en_written":["e:Excellent|Good|Fair|Poor","English: written",0],"lang_zh_spoken":["e:Excellent|Good|Fair|Poor","Chinese: spoken",0],"lang_zh_written":["e:Excellent|Good|Fair|Poor","Chinese: written",0],"lang_ms_spoken":["e:Excellent|Good|Fair|Poor","Malay: spoken",0],"lang_ms_written":["e:Excellent|Good|Fair|Poor","Malay: written",0],"lang_other":["t:30","Other language",0],"lang_other_spoken":["e:Excellent|Good|Fair|Poor","Other language: spoken",0],"lang_other_written":["e:Excellent|Good|Fair|Poor","Other language: written",0],"typing":["e:Fast|Normal|Slow","Typing",0],"software":["m:Word|Excel|PowerPoint|Outlook","Software",0],"other_skills":["t:300","Other skills",0],"job_1_company":["t:100","Employment 1: company",0],"job_1_nature":["t:100","Employment 1: nature of business",0],"job_1_location":["t:60","Employment 1: location",0],"job_1_position":["t:60","Employment 1: position",0],"job_1_from":["mo","Employment 1: from",0],"job_1_to":["mo","Employment 1: to",0],"job_1_notes":["t:500","Employment 1: notes and reason for leaving",0],"job_2_company":["t:100","Employment 2: company",0],"job_2_nature":["t:100","Employment 2: nature of business",0],"job_2_location":["t:60","Employment 2: location",0],"job_2_position":["t:60","Employment 2: position",0],"job_2_from":["mo","Employment 2: from",0],"job_2_to":["mo","Employment 2: to",0],"job_2_notes":["t:500","Employment 2: notes and reason for leaving",0],"job_3_company":["t:100","Employment 3: company",0],"job_3_nature":["t:100","Employment 3: nature of business",0],"job_3_location":["t:60","Employment 3: location",0],"job_3_position":["t:60","Employment 3: position",0],"job_3_from":["mo","Employment 3: from",0],"job_3_to":["mo","Employment 3: to",0],"job_3_notes":["t:500","Employment 3: notes and reason for leaving",0],"heard":["e:Newspaper ads|Friends or relatives|Websites|Career fair","How they learned about {agency}",0],"applied_before":["b","Applied to {agency} before",0],"relative":["b","Relative or friend at {agency}",0],"relative_name":["t:100","Relative or friend: name and relationship",0],"convicted":["b","Convicted of a criminal offence",0],"conviction_note":["t:500","Conviction details",0],"licence":["b","Driving licence",0],"transport":["t:60","Transport to work",0],"ref_1_name":["t:60","Reference 1: name",0],"ref_1_title":["t:60","Reference 1: title",0],"ref_1_company":["t:100","Reference 1: company",0],"ref_1_address":["t:150","Reference 1: short address",0],"ref_1_phone":["t:25","Reference 1: contact number",0],"ref_2_name":["t:60","Reference 2: name",0],"ref_2_title":["t:60","Reference 2: title",0],"ref_2_company":["t:100","Reference 2: company",0],"ref_2_address":["t:150","Reference 2: short address",0],"ref_2_phone":["t:25","Reference 2: contact number",0]}'::jsonb
$$;
revoke all on function public.personnel_fields() from public, anon, authenticated;

create or replace function public.personnel_clean(p_data jsonb)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  f jsonb := public.personnel_fields();
  k text; v jsonb; spec jsonb; kind text; s text; parts text[]; out jsonb := '{}'::jsonb; x jsonb; n numeric; l text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then return jsonb_build_object('error', 'bad-field', 'field', null); end if;
  for k, v in select key, value from jsonb_each(p_data) loop
    spec := f -> k;
    if spec is null then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
    if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then continue; end if;
    kind := spec ->> 0;
    parts := string_to_array(kind, ':');
    if parts[1] = 'b' then
      if jsonb_typeof(v) <> 'boolean' then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
      out := out || jsonb_build_object(k, v);
      continue;
    end if;
    if parts[1] = 'i' then
      if jsonb_typeof(v) <> 'number' then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
      n := v::text::numeric;
      if n <> trunc(n) or n < parts[2]::numeric or n > parts[3]::numeric then
        return jsonb_build_object('error', 'bad-field', 'field', k);
      end if;
      out := out || jsonb_build_object(k, n::int);
      continue;
    end if;
    if parts[1] = 'm' then
      if jsonb_typeof(v) <> 'array' then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
      for x in select value from jsonb_array_elements(v) loop
        if jsonb_typeof(x) <> 'string' or not (x #>> '{}' = any (string_to_array(substr(kind, 3), '|'))) then
          return jsonb_build_object('error', 'bad-field', 'field', k);
        end if;
      end loop;
      out := out || jsonb_build_object(k, (select jsonb_agg(distinct e) from jsonb_array_elements_text(v) e));
      continue;
    end if;
    if jsonb_typeof(v) <> 'string' then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
    s := btrim(regexp_replace(v #>> '{}', '[\r\n\t]+', ' ', 'g'));
    if s = '' then continue; end if;
    if parts[1] = 't' then
      if char_length(s) > parts[2]::int or s ~ '[<>]' then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
    elsif parts[1] = 'l' then
      -- an answer of a reference list, kept by its key: a country by its
      -- ISO code, a bank by its id; its name (an older tab's) is taken too
      l := null;
      if parts[2] = 'country' then
        select c.code into l from public.countries c where c.code = upper(s) or c.name = s;
      elsif parts[2] = 'bank' then
        select b.id::text into l from public.banks b
         where b.payroll_name is not null and b.active and (b.id::text = lower(s) or b.payroll_name = s);
      end if;
      if l is null then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
      s := l;
    elsif parts[1] = 'e' then
      if not (s = any (string_to_array(substr(kind, 3), '|'))) then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
    elsif parts[1] = 'd' then
      if s !~ '^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$' or to_char(to_date(s, 'YYYY-MM-DD'), 'YYYY-MM-DD') <> s then
        return jsonb_build_object('error', 'bad-field', 'field', k);
      end if;
    elsif parts[1] = 'y' then
      if s !~ '^(19|20)[0-9]{2}$' then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
    elsif parts[1] = 'mo' then
      if s !~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$' then return jsonb_build_object('error', 'bad-field', 'field', k); end if;
    else
      return jsonb_build_object('error', 'bad-field', 'field', k);
    end if;
    out := out || jsonb_build_object(k, s);
  end loop;
  return jsonb_build_object('ok', true, 'data', out);
end $$;
revoke all on function public.personnel_clean(jsonb) from public, anon, authenticated;

create or replace function public.personnel_terms_set(p_member uuid, p_join date, p_status text, p_type text,
  p_probation integer, p_contract_end date, p_superior uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.team_members; t public.team_members; r public.personnel_records; moves text[] := '{}';
begin
  if not public.ops_granted('team.personnel', 'work') then return jsonb_build_object('error', 'denied'); end if;
  me := public.ops_me();
  select * into t from public.team_members where id = p_member;
  if t.id is null then return jsonb_build_object('error', 'not-found'); end if;
  if p_status is not null and not exists (select 1 from public.employment_types e where e.ac_status = p_status and e.active) then
    return jsonb_build_object('error', 'bad-status');
  end if;
  if p_type is not null and p_type not in ('FT', 'PT', 'CT') then return jsonb_build_object('error', 'bad-type'); end if;
  if p_probation is not null and (p_probation < 0 or p_probation > 12) then return jsonb_build_object('error', 'bad-probation'); end if;
  if p_join is not null and (p_join < date '2023-08-14' or p_join > date '2099-12-31') then return jsonb_build_object('error', 'bad-date'); end if;
  if p_contract_end is not null and p_join is not null and p_contract_end <= p_join then return jsonb_build_object('error', 'bad-end'); end if;
  if p_superior is not null and (p_superior = p_member or not exists (select 1 from public.team_members s where s.id = p_superior and s.active)) then
    return jsonb_build_object('error', 'bad-superior');
  end if;
  insert into public.personnel_records (team_member_id) values (p_member) on conflict (team_member_id) do nothing;
  select * into r from public.personnel_records where team_member_id = p_member for update;
  if r.join_date is distinct from p_join then moves := moves || 'Join date'::text; end if;
  if r.employee_status is distinct from p_status then moves := moves || 'Employee status'::text; end if;
  if r.employee_type is distinct from p_type then moves := moves || 'Employee type'::text; end if;
  if r.probation_months is distinct from p_probation then moves := moves || 'Probation'::text; end if;
  if r.contract_end is distinct from p_contract_end then moves := moves || 'End of contract'::text; end if;
  if r.superior_id is distinct from p_superior then moves := moves || 'Reports to'::text; end if;
  if cardinality(moves) = 0 then return public.personnel_json(p_member, true); end if;
  update public.personnel_records set join_date = p_join, employee_status = p_status, employee_type = p_type,
         probation_months = p_probation, contract_end = p_contract_end, superior_id = p_superior,
         probation_told_at = case when r.join_date is distinct from p_join or r.probation_months is distinct from p_probation
                                  then null else r.probation_told_at end,
         updated_at = now(), updated_by = me.id
   where team_member_id = p_member;
  insert into public.activity_log (actor, action, subject, detail)
  values (coalesce(me.name, 'admin'), 'team.edited', t.name, 'Employment terms: ' || array_to_string(moves, ', '));
  return public.personnel_json(p_member, true);
end $$;
revoke all on function public.personnel_terms_set(uuid, date, text, text, integer, date, uuid) from public, anon;
grant execute on function public.personnel_terms_set(uuid, date, text, text, integer, date, uuid) to authenticated;

create or replace function public.supplier_values_check(p jsonb, p_pay boolean)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  o jsonb := '{}'::jsonb;
  v text;
  k text;
  kind text := nullif(btrim(coalesce(p->>'kind', '')), '');
  mail constant text := '^[^@\s]+@[^@\s]+\.[^@\s]+$';
begin
  if kind is null or kind not in ('company', 'individual') then return jsonb_build_object('error', 'bad-kind'); end if;
  o := o || jsonb_build_object('kind', kind);
  v := btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g'));
  if length(v) < 2 or length(v) > 160 then return jsonb_build_object('error', 'bad-name'); end if;
  o := o || jsonb_build_object('name', v);
  v := regexp_replace(coalesce(p->>'brn', ''), '[^0-9]', '', 'g');
  if (kind = 'company' or v <> '') and public.brn_check(v, 'MY', null) is not null then return jsonb_build_object('error', 'bad-brn'); end if;
  o := o || jsonb_build_object('brn', nullif(v, ''));
  v := upper(regexp_replace(coalesce(p->>'tin', ''), '\s+', '', 'g'));
  if v !~ '^[A-Z0-9]{5,20}$' then return jsonb_build_object('error', 'bad-tin'); end if;
  o := o || jsonb_build_object('tin', v);
  v := upper(regexp_replace(coalesce(p->>'sst_no', ''), '\s+', '', 'g'));
  if v <> '' and v !~ '^[A-Z][0-9]{2}-[0-9]{4}-[0-9]{8}$' then return jsonb_build_object('error', 'bad-sst_no'); end if;
  o := o || jsonb_build_object('sst_no', nullif(v, ''));
  foreach k in array array['phone', 'mobile'] loop
    if not public.supplier_number_ok(p->>k, k = 'mobile') then return jsonb_build_object('error', 'bad-' || k); end if;
    o := o || jsonb_build_object(k, btrim(p->>k));
  end loop;
  v := btrim(coalesce(p->>'address', ''));
  if length(v) < 10 or length(v) > 400 then return jsonb_build_object('error', 'bad-address'); end if;
  o := o || jsonb_build_object('address', v);
  foreach k in array array['contact_name', 'designation'] loop
    v := btrim(regexp_replace(coalesce(p->>k, ''), '\s+', ' ', 'g'));
    if length(v) < 2 or length(v) > 80 then return jsonb_build_object('error', 'bad-' || k); end if;
    o := o || jsonb_build_object(k, v);
  end loop;
  foreach k in array array['email', 'finance_email'] loop
    v := lower(btrim(coalesce(p->>k, '')));
    if v !~ mail or length(v) > 160 then return jsonb_build_object('error', 'bad-' || k); end if;
    o := o || jsonb_build_object(k, v);
  end loop;
  v := coalesce(p->>'payment_term', '');
  if v not in ('NET 7', 'NET 14', 'NET 30', 'NET 45', 'NET 60') then return jsonb_build_object('error', 'bad-payment_term'); end if;
  o := o || jsonb_build_object('payment_term', v);
  v := coalesce(nullif(p->>'currency', ''), public.agency('currency'));
  if v not in (public.agency('currency'), 'SGD') then return jsonb_build_object('error', 'bad-currency'); end if;
  o := o || jsonb_build_object('currency', v);
  if not p_pay then return o; end if;
  v := regexp_replace(coalesce(p->>'nric', ''), '[^0-9]', '', 'g');
  if kind = 'individual' then
    if v !~ '^[0-9]{12}$' then return jsonb_build_object('error', 'bad-nric'); end if;
    o := o || jsonb_build_object('nric', substr(v, 1, 6) || '-' || substr(v, 7, 2) || '-' || substr(v, 9, 4));
  else
    o := o || jsonb_build_object('nric', null);
  end if;
  v := btrim(regexp_replace(coalesce(p->>'payee_name', ''), '\s+', ' ', 'g'));
  if length(v) < 2 or length(v) > 120 then return jsonb_build_object('error', 'bad-payee_name'); end if;
  o := o || jsonb_build_object('payee_name', v);
  v := coalesce(p->>'bank_name', '');
  if not exists (select 1 from public.banks b where b.word = v and b.active) then return jsonb_build_object('error', 'bad-bank_name'); end if;
  o := o || jsonb_build_object('bank_name', v);
  v := regexp_replace(coalesce(p->>'bank_account', ''), '[\s-]', '', 'g');
  if v !~ '^[0-9]{6,20}$' then return jsonb_build_object('error', 'bad-bank_account'); end if;
  o := o || jsonb_build_object('bank_account', v);
  v := upper(regexp_replace(coalesce(p->>'swift', ''), '\s+', '', 'g'));
  if v <> '' and v !~ '^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$' then return jsonb_build_object('error', 'bad-swift'); end if;
  o := o || jsonb_build_object('swift', nullif(v, ''));
  v := btrim(coalesce(p->>'bank_address', ''));
  if length(v) > 300 then return jsonb_build_object('error', 'bad-bank_address'); end if;
  o := o || jsonb_build_object('bank_address', nullif(v, ''));
  return o;
end $$;
revoke all on function public.supplier_values_check(jsonb, boolean) from public, anon, authenticated;

create or replace function public.creator_pay_check(p jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  v_kind text := btrim(coalesce(p->>'bill_kind', ''));
  v_id   text := upper(regexp_replace(coalesce(p->>'id_no', ''), '[\s-]', '', 'g'));
  v_name text := btrim(regexp_replace(coalesce(p->>'legal_name', ''), '\s+', ' ', 'g'));
  v_tin  text := upper(regexp_replace(coalesce(p->>'tin', ''), '\s', '', 'g'));
  v_addr text := btrim(coalesce(p->>'address', ''));
  v_cur  text := upper(btrim(coalesce(p->>'currency', '')));
  v_meth text := btrim(coalesce(p->>'method', ''));
  v_bank text := btrim(coalesce(p->>'bank', ''));
  v_acct text := upper(regexp_replace(coalesce(p->>'account', ''), '[\s-]', '', 'g'));
  v_pay  text := btrim(regexp_replace(coalesce(p->>'payee', ''), '\s+', ' ', 'g'));
  v_mail text := lower(btrim(coalesce(p->>'email', '')));
  v_wa   text := regexp_replace(coalesce(p->>'whatsapp', ''), '\D', '', 'g');
  v_w    text;
  v_bank_cc text;
begin
  if v_kind not in ('nric', 'passport', 'brn') then return jsonb_build_object('field', 'bill_kind'); end if;
  if v_kind = 'nric' and v_id !~ '^\d{12}$' then return jsonb_build_object('field', 'id_no'); end if;
  if v_kind = 'brn' and public.brn_check(v_id, 'MY', null) is not null then return jsonb_build_object('field', 'id_no'); end if;
  if v_kind = 'passport' and v_id !~ '^[A-Z0-9]{5,20}$' then return jsonb_build_object('field', 'id_no'); end if;
  if v_kind = 'nric' then v_id := substr(v_id, 1, 6) || '-' || substr(v_id, 7, 2) || '-' || substr(v_id, 9, 4); end if;
  if length(v_name) < 2 or length(v_name) > 120 then return jsonb_build_object('field', 'legal_name'); end if;
  -- every word of the name opens on a capital, the rest as typed
  select string_agg(upper(left(w, 1)) || substr(w, 2), ' ' order by n) into v_w
    from regexp_split_to_table(v_name, ' ') with ordinality as t(w, n);
  v_name := v_w;
  -- the bill is issued and paid to the legal name, so the account holder is it
  v_pay := v_name;
  if v_tin <> '' and v_tin !~ '^[A-Z0-9]{5,20}$' then return jsonb_build_object('field', 'tin'); end if;
  if length(v_addr) < 5 or length(v_addr) > 300 then return jsonb_build_object('field', 'address'); end if;
  if v_cur not in ('MYR', 'SGD') then return jsonb_build_object('field', 'currency'); end if;
  if not ((v_cur = 'MYR' and v_meth in ('bank', 'duitnow', 'tng')) or (v_cur = 'SGD' and v_meth in ('bank', 'paynow'))) then
    return jsonb_build_object('field', 'method');
  end if;
  if v_meth = 'bank' then
    -- a bank of the one list (`banks`), in the currency's country
    select b.country into v_bank_cc from public.banks b where b.word = v_bank and b.active;
    if v_bank_cc is null or ((v_cur = 'SGD') <> (v_bank_cc = 'SG')) then
      return jsonb_build_object('field', 'bank');
    end if;
  else
    v_bank := '';
  end if;
  if v_acct !~ '^[A-Z0-9]{6,34}$' then return jsonb_build_object('field', 'account'); end if;
  if length(v_pay) < 2 or length(v_pay) > 120 then return jsonb_build_object('field', 'payee'); end if;
  if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_mail) > 160 then return jsonb_build_object('field', 'email'); end if;
  if length(v_wa) < 8 or length(v_wa) > 15 then return jsonb_build_object('field', 'whatsapp'); end if;
  if coalesce(p->>'confirm', '') not in ('true', 'on', '1') then return jsonb_build_object('field', 'confirm'); end if;
  return jsonb_build_object('values', jsonb_build_object('bill_kind', v_kind, 'id_no', v_id, 'legal_name', v_name,
    'tin', nullif(v_tin, ''), 'address', v_addr, 'currency', v_cur, 'method', v_meth, 'bank', nullif(v_bank, ''),
    'account', v_acct, 'payee', v_pay, 'email', v_mail, 'whatsapp', v_wa));
end $$;
revoke all on function public.creator_pay_check(jsonb) from public, anon, authenticated;

create or replace function public.hiring_doc_terms(p_kind text, p jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  t jsonb := coalesce(p, '{}'::jsonb);
  v_type text := coalesce(t->>'type', '');
  v_prob int; v_reply int; v_start date; v_end date;
  v_txt text;
  e public.employment_types;
begin
  if char_length(btrim(coalesce(t->>'position', ''))) not between 2 and 80 then return jsonb_build_object('error', 'bad-position'); end if;
  select * into e from public.employment_types x where x.key = v_type and x.offered and x.active;
  if e.id is null then return jsonb_build_object('error', 'bad-type'); end if;
  begin
    v_prob := coalesce(nullif(t->>'probation_months', ''), '0')::int;
    v_reply := coalesce(nullif(t->>'reply_days', ''), case when p_kind = 'offer' then '3' else '7' end)::int;
    v_start := nullif(t->>'start', '')::date;
    v_end := nullif(t->>'end', '')::date;
  exception when others then return jsonb_build_object('error', 'bad-request');
  end;
  if v_prob < 0 or v_prob > 12 then return jsonb_build_object('error', 'bad-probation'); end if;
  if v_reply < 1 or v_reply > 14 then return jsonb_build_object('error', 'bad-reply'); end if;
  if v_start is null or v_start < date '2023-08-14' or v_start > date '2099-12-31' then return jsonb_build_object('error', 'bad-start'); end if;
  if e.needs_end and (v_end is null or v_end <= v_start) then return jsonb_build_object('error', 'bad-end'); end if;
  if not e.needs_end then v_end := null; end if;
  foreach v_txt in array array['scope', 'duties', 'place'] loop
    if char_length(coalesce(t->>v_txt, '')) > (case v_txt when 'duties' then 2000 else 300 end) then
      return jsonb_build_object('error', 'too-long', 'field', v_txt);
    end if;
  end loop;
  if p_kind = 'offer' and char_length(btrim(coalesce(t->>'scope', ''))) < 2 then return jsonb_build_object('error', 'bad-scope'); end if;
  if p_kind = 'contract' and char_length(btrim(coalesce(t->>'duties', ''))) < 2 then return jsonb_build_object('error', 'bad-duties'); end if;
  return jsonb_build_object('ok', true, 'terms', jsonb_strip_nulls(jsonb_build_object(
    'position', btrim(t->>'position'), 'type', v_type, 'probation_months', v_prob, 'reply_days', v_reply,
    -- the type's words as the document is made, kept with it
    'type_name', e.name, 'type_word', e.candidate_word, 'type_doc', e.doc_word, 'type_mark', e.doc_mark,
    'statutory', e.statutory,
    'start', v_start, 'end', v_end,
    'scope', nullif(btrim(coalesce(t->>'scope', '')), ''), 'duties', nullif(btrim(coalesce(t->>'duties', '')), ''),
    'place', nullif(btrim(coalesce(t->>'place', '')), ''))));
end $$;
revoke all on function public.hiring_doc_terms(text, jsonb) from public, anon, authenticated;

create or replace function public.hiring_make_colleague(p_id uuid, p_values jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me public.team_members := public.ops_me();
  c public.hiring_candidates;
  ctr public.hiring_docs;
  v jsonb := coalesce(p_values, '{}'::jsonb);
  v_email text := lower(btrim(coalesce(v->>'email', '')));
  v_role text := btrim(coalesce(v->>'role', ''));
  v_staff text := upper(btrim(coalesce(v->>'staff_code', '')));
  v_dept text := btrim(coalesce(v->>'department', ''));
  v_pos text := btrim(coalesce(v->>'designation', ''));
  v_day date;
  v_dm uuid;
  v_mobile text;
  v_type text;
  v_et public.employment_types;
  v_id uuid;
begin
  if me.id is null or not public.ops_granted('team.hiring', 'manage') then return jsonb_build_object('error', 'denied'); end if;
  /* A sign-in is made as Add member makes one: Team Full Access too. */
  if not public.allowed('team', 'manage') then return jsonb_build_object('error', 'team-access'); end if;
  select * into c from public.hiring_candidates where id = p_id for update;
  if c.id is null or c.removed_at is not null then return jsonb_build_object('error', 'not-found'); end if;
  if c.member_id is not null then return jsonb_build_object('ok', true, 'id', c.member_id, 'again', true); end if;
  select * into ctr from public.hiring_docs where candidate_id = c.id and kind = 'contract' and state = 'confirmed'
   order by confirmed_at desc limit 1;
  if ctr.id is null or not exists (select 1 from public.hiring_docs d where d.candidate_id = c.id and d.kind = 'offer' and d.state = 'confirmed') then
    return jsonb_build_object('error', 'not-ready');
  end if;
  begin
    v_day := nullif(v->>'first_day', '')::date;
    v_dm := nullif(v->>'dm', '')::uuid;
  exception when others then return jsonb_build_object('error', 'bad-request');
  end;
  if char_length(v_email) not between 5 and 160 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'bad-email'); end if;
  if not exists (select 1 from public.team_roles r where r.slug = v_role) then return jsonb_build_object('error', 'bad-role'); end if;
  if v_staff !~ '^[A-Z0-9]{3,8}$' then return jsonb_build_object('error', 'bad-staff'); end if;
  if not exists (select 1 from public.departments d where d.key = v_dept and d.active) then return jsonb_build_object('error', 'bad-department'); end if;
  if char_length(v_pos) not between 2 and 80 then return jsonb_build_object('error', 'bad-position'); end if;
  if v_day is null or v_day < date '2023-08-14' or v_day > date '2099-12-31' then return jsonb_build_object('error', 'bad-day'); end if;
  if v_dm is null or not exists (select 1 from public.team_members t where t.id = v_dm and t.active) then return jsonb_build_object('error', 'bad-dm'); end if;
  if exists (select 1 from public.team_members t where lower(t.email) = v_email and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'email');
  end if;
  if exists (select 1 from public.team_members t where t.staff_code = v_staff and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'staff_code');
  end if;
  if exists (select 1 from public.team_members t where lower(t.name) = lower(c.name) and t.removed_at is null) then
    return jsonb_build_object('error', 'taken', 'field', 'name');
  end if;
  v_mobile := case when char_length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) between 8 and 15 then btrim(c.phone) end;
  begin
    insert into public.team_members (name, email, role, staff_code, designation, department, mobile, active)
    values (c.name, v_email, v_role, v_staff, v_pos, v_dept, v_mobile, true)
    returning id into v_id;
  exception
    when unique_violation then return jsonb_build_object('error', 'taken');
    when raise_exception or insufficient_privilege then return jsonb_build_object('error', 'refused', 'reason', sqlerrm);
  end;
  v_type := ctr.terms->>'type';
  select * into v_et from public.employment_types e where e.key = v_type;
  insert into public.personnel_records (team_member_id, join_date, employment_type_id, employee_status, employee_type, probation_months,
                                        contract_end, superior_id, updated_by)
  values (v_id, v_day, v_et.id, v_et.ac_status, v_et.ac_type,
    coalesce(nullif(ctr.terms->>'probation_months', '')::int, 0),
    nullif(ctr.terms->>'end', '')::date, v_dm, me.id)
  on conflict (team_member_id) do nothing;
  insert into public.team_welcome (member_id, first_day, dm_id, made_by) values (v_id, v_day, v_dm, me.id)
  on conflict (member_id) do nothing;
  insert into public.team_onboarding (member_id) values (v_id) on conflict (member_id) do nothing;
  update public.hiring_candidates set stage = 'hired', member_id = v_id, hired_at = now(), last_step_at = now(), updated_at = now()
   where id = c.id;
  perform public.hiring_log(c.id, 'candidate.hired', v_staff || ' · first day ' || public.register_day(v_day));
  insert into public.activity_log (actor, action, subject, detail)
  values (me.name, 'team.added', c.name, v_email || ' · ' || coalesce((select r.name from public.team_roles r where r.slug = v_role), v_role)
    || ' · made from a candidate');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.hiring_make_colleague(uuid, jsonb) from public, anon;
grant execute on function public.hiring_make_colleague(uuid, jsonb) to authenticated;

-- END OF REFERENCE LISTS

select public.functions_tidy();
