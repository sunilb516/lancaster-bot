import type { FieldType } from './types';

export const JOB_STATUSES = ['Student', 'Retired', 'Unemployed', 'Employed'];

/** Industry + title only apply when job status is this value. */
export const EMPLOYED_STATUS = 'Employed';

export const JOB_INDUSTRIES = [
  'Accounting & Bookkeeping',
  'Agriculture & Fishing',
  'Arts, Media & Entertainment',
  'Automotive',
  'Casinos & Gaming',
  'Construction & Skilled Trades',
  'Consulting Services',
  'Cryptocurrency & Digital Assets',
  'Education',
  'Energy & Utilities',
  'Engineering & Architecture',
  'Financial Services (Banking & Credit)',
  'Government & Public Safety',
  'Healthcare',
  'Hospitality & Food Services',
  'Insurance',
  'Investments & Wealth Management',
  'Legal Services',
  'Manufacturing',
  'Marketing & Advertising',
  'Media & Publishing',
  'Money Services & Foreign Exchange',
  'Nonprofits & Charities',
  'Pharmaceuticals & Biotechnology',
  'Real Estate',
  'Retail',
  'Software & Technology',
  'Telecommunications',
  'Transportation & Logistics',
  'Wholesale & Distribution',
];

export const JOB_TITLES = `Account Executive
Account Manager
Accountant
Accounts Payable Specialist
Accounts Receivable Specialist
Actuarial Analyst
Administrative Assistant
Air Cargo Agent
Architect (Building Design)
Assistant Controller
Audio Engineer
Auditor
Automotive Dealer
Automotive Salesperson
Automotive Service Technician (Mechanic)
Bailiff
Baker
Bank Branch Manager
Bank Teller
Barber
Bartender
Blockchain Developer
Boilermaker
Bookkeeper
Bricklayer
Broadcast Journalist
Bus Driver
Business Intelligence Analyst
Butcher
Call Centre Service Representative
Camera Operator (Film/TV)
Cannabis Store Owner
Carpenter
Cashier
Casino Cage Cashier
Casino Dealer
Catering Manager
Chef
Chemical Engineer
Chiropractor
Civil Engineer
Claims Adjuster
Cloud Architect
Collections Specialist
College Professor
Commercial Photographer
Compliance Manager
Compliance Officer
Computer Engineer
Construction Electrician
Construction Estimator
Construction Foreperson
Construction Labourer
Construction Manager
Convenience Store Owner
Correctional Officer
Court Reporter
Credit Analyst
Criminal Defence Lawyer
Customer Service Manager
Customer Service Representative
Customer Success Manager
Data Analyst
Data Engineer
Data Governance Analyst
Data Scientist
Database Administrator
Debt Collector
Delivery Driver
Dental Assistant
Dental Hygienist
Dentist
Dietitian
Early Childhood Educator
Editor (Publishing/Media)
Electrical Engineer
Electrician (Construction)
Estates & Trust Officer
Esthetician
Event Coordinator
Event Planner
Executive Assistant
Family Lawyer
Family Physician
Film/TV Producer
Financial Analyst
Financial Controller
Financial Planner
Firefighter
Flight Attendant
Forklift Operator
Fraud Analyst
Fraud Manager
Freight Forwarder
Gaming Floor Supervisor
Gaming Operations Manager
Gaming Surveillance Operator
Gas Station Owner
Graphic Designer
Groundskeeper
Hair Stylist
Heating & Cooling Technician (HVAC)
Heavy Equipment Operator
Help Desk Analyst
Home Inspector
Hotel Concierge
Hotel Front Desk Agent
Hotel Housekeeping Supervisor
Hotel Manager
Industrial Electrician
Industrial Engineer
Industrial Machinist
Industrial Millwright
Information Security Analyst
Information Security Manager
Insurance Agent
Insurance Underwriter
Interior Architect/Designer
Investment Advisor
Investment Banker
Investment Broker
IT Program Manager
IT Project Manager
Janitorial Supervisor
Jewellery & Precious Metals Dealer
Laboratory Manager
Laboratory Technician
Landscape Architect
Lawyer
Legal Assistant
Legal Counsel
Librarian
Liquor Store Owner
Loan Officer
Logging Equipment Operator
Logistics Coordinator
Lumber Grader
Machine Operator (Factory/Industrial)
Makeup Artist
Manufacturing Engineer
Mechanical Engineer
Mental Health Counsellor
Metal Fabricator
Mining Engineer
Money Services Business Owner
Mortgage Agent
Mortgage Broker
Mortgage Underwriter
Network Administrator
Network Engineer
Nurse Practitioner
Occupational Therapist
Office Administrator
Office Manager
Optical Dispenser (Optician)
Optometrist
Painter & Decorator
Paralegal
Paramedic
Park Ranger
Pawnbroker
Payroll Administrator
Personal Support Worker
Personal Trainer
Petroleum Engineer
Pharmacist
Pharmacy Technician
Physician Assistant
Physiotherapist
Pilot
Plumber
Police Officer
Power Line Technician
Power System Operator
Product Designer
Product Manager
Professional Poker Player
Property Administrator
Property Manager
Psychiatrist
Pulp Mill Operator
Rail Operations Manager
Rail Traffic Controller
Railway Conductor
Real Estate Appraiser
Real Estate Broker
Real Estate Developer
Real Estate Salesperson
Receptionist
Recruiter
Registered Massage Therapist
Registered Nurse
Registered Practical Nurse
Research Associate
Research Scientist
Respiratory Therapist
Restaurant Manager
Restaurant Owner
Restaurant Server
Retail Buyer
Retail Store Manager
Retail Store Owner
Ride-Share Driver
Safety Officer
Sales Manager
Sawmill Operator
School Principal
Securities Broker
Securities Representative
Security Guard
Sheet Metal Worker
Ship Captain
Slot Attendant
Social Worker
Software Developer
Software Operations Engineer (DevOps)
Specialist Physician
Speech-Language Pathologist
Sports Instructor/Coach
Systems Administrator
Talent Acquisition Specialist
Tattoo Artist
Taxi Driver
Teacher (Elementary/Secondary)
Technical Support Specialist
Tobacco Store / Wholesale Owner
Train Driver
Travel Agent
Treasury Analyst
Truck Driver
User Experience Designer
User Experience Researcher
Vending Machine Operator Owner
Veterinarian
Veterinary Technician
Video Editor
Warehouse Associate
Warehouse Manager
Warehouse Supervisor
Wastewater Treatment Operator
Water Treatment Operator
Welder
White-Label ATM Operator Owner
Wind Turbine Technician
Woodworking Machine Operator`
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean);

/** Which job titles belong to which industry - used to fill job details that go together ("Automotive" → "Automotive Dealer"). */
export const INDUSTRY_TITLES: Record<string, string[]> = {
  'Accounting & Bookkeeping': ['Accountant', 'Accounts Payable Specialist', 'Accounts Receivable Specialist', 'Assistant Controller', 'Auditor', 'Bookkeeper', 'Financial Controller', 'Payroll Administrator'],
  'Agriculture & Fishing': ['Groundskeeper', 'Logging Equipment Operator', 'Lumber Grader', 'Sawmill Operator', 'Ship Captain'],
  'Arts, Media & Entertainment': ['Audio Engineer', 'Camera Operator (Film/TV)', 'Commercial Photographer', 'Film/TV Producer', 'Graphic Designer', 'Makeup Artist', 'Tattoo Artist', 'Video Editor'],
  Automotive: ['Automotive Dealer', 'Automotive Salesperson', 'Automotive Service Technician (Mechanic)', 'Gas Station Owner'],
  'Casinos & Gaming': ['Casino Cage Cashier', 'Casino Dealer', 'Gaming Floor Supervisor', 'Gaming Operations Manager', 'Gaming Surveillance Operator', 'Professional Poker Player', 'Slot Attendant'],
  'Construction & Skilled Trades': ['Boilermaker', 'Bricklayer', 'Carpenter', 'Construction Electrician', 'Construction Estimator', 'Construction Foreperson', 'Construction Labourer', 'Construction Manager', 'Electrician (Construction)', 'Heating & Cooling Technician (HVAC)', 'Heavy Equipment Operator', 'Home Inspector', 'Painter & Decorator', 'Plumber', 'Sheet Metal Worker', 'Welder'],
  'Consulting Services': ['Business Intelligence Analyst', 'Data Analyst', 'Executive Assistant', 'Office Manager', 'Recruiter', 'Talent Acquisition Specialist'],
  'Cryptocurrency & Digital Assets': ['Blockchain Developer', 'Compliance Officer', 'Data Governance Analyst'],
  Education: ['College Professor', 'Early Childhood Educator', 'Librarian', 'Research Associate', 'School Principal', 'Sports Instructor/Coach', 'Teacher (Elementary/Secondary)'],
  'Energy & Utilities': ['Mining Engineer', 'Petroleum Engineer', 'Power Line Technician', 'Power System Operator', 'Wastewater Treatment Operator', 'Water Treatment Operator', 'Wind Turbine Technician'],
  'Engineering & Architecture': ['Architect (Building Design)', 'Chemical Engineer', 'Civil Engineer', 'Electrical Engineer', 'Industrial Engineer', 'Interior Architect/Designer', 'Landscape Architect'],
  'Financial Services (Banking & Credit)': ['Bank Branch Manager', 'Bank Teller', 'Collections Specialist', 'Compliance Manager', 'Credit Analyst', 'Debt Collector', 'Fraud Analyst', 'Fraud Manager', 'Loan Officer', 'Mortgage Agent', 'Mortgage Broker', 'Mortgage Underwriter', 'Treasury Analyst'],
  'Government & Public Safety': ['Bailiff', 'Correctional Officer', 'Court Reporter', 'Firefighter', 'Paramedic', 'Park Ranger', 'Police Officer', 'Safety Officer', 'Security Guard'],
  Healthcare: ['Chiropractor', 'Dental Assistant', 'Dental Hygienist', 'Dentist', 'Dietitian', 'Family Physician', 'Mental Health Counsellor', 'Nurse Practitioner', 'Occupational Therapist', 'Optical Dispenser (Optician)', 'Optometrist', 'Personal Support Worker', 'Physician Assistant', 'Physiotherapist', 'Psychiatrist', 'Registered Massage Therapist', 'Registered Nurse', 'Registered Practical Nurse', 'Respiratory Therapist', 'Specialist Physician', 'Speech-Language Pathologist', 'Veterinarian', 'Veterinary Technician'],
  'Hospitality & Food Services': ['Baker', 'Bartender', 'Catering Manager', 'Chef', 'Event Coordinator', 'Event Planner', 'Hotel Concierge', 'Hotel Front Desk Agent', 'Hotel Housekeeping Supervisor', 'Hotel Manager', 'Janitorial Supervisor', 'Restaurant Manager', 'Restaurant Owner', 'Restaurant Server', 'Travel Agent'],
  Insurance: ['Actuarial Analyst', 'Claims Adjuster', 'Insurance Agent', 'Insurance Underwriter'],
  'Investments & Wealth Management': ['Estates & Trust Officer', 'Financial Analyst', 'Financial Planner', 'Investment Advisor', 'Investment Banker', 'Investment Broker', 'Securities Broker', 'Securities Representative'],
  'Legal Services': ['Criminal Defence Lawyer', 'Family Lawyer', 'Lawyer', 'Legal Assistant', 'Legal Counsel', 'Paralegal'],
  Manufacturing: ['Industrial Electrician', 'Industrial Machinist', 'Industrial Millwright', 'Machine Operator (Factory/Industrial)', 'Manufacturing Engineer', 'Mechanical Engineer', 'Metal Fabricator', 'Pulp Mill Operator', 'Woodworking Machine Operator'],
  'Marketing & Advertising': ['Account Executive', 'Account Manager', 'Product Designer', 'Sales Manager'],
  'Media & Publishing': ['Broadcast Journalist', 'Editor (Publishing/Media)'],
  'Money Services & Foreign Exchange': ['Jewellery & Precious Metals Dealer', 'Money Services Business Owner', 'Pawnbroker', 'White-Label ATM Operator Owner'],
  'Nonprofits & Charities': ['Administrative Assistant', 'Office Administrator', 'Social Worker'],
  'Pharmaceuticals & Biotechnology': ['Laboratory Manager', 'Laboratory Technician', 'Pharmacist', 'Pharmacy Technician', 'Research Scientist'],
  'Real Estate': ['Property Administrator', 'Property Manager', 'Real Estate Appraiser', 'Real Estate Broker', 'Real Estate Developer', 'Real Estate Salesperson'],
  Retail: ['Barber', 'Cannabis Store Owner', 'Cashier', 'Convenience Store Owner', 'Esthetician', 'Hair Stylist', 'Liquor Store Owner', 'Personal Trainer', 'Receptionist', 'Retail Buyer', 'Retail Store Manager', 'Retail Store Owner'],
  'Software & Technology': ['Cloud Architect', 'Computer Engineer', 'Customer Success Manager', 'Data Engineer', 'Data Scientist', 'Database Administrator', 'Help Desk Analyst', 'Information Security Analyst', 'Information Security Manager', 'IT Program Manager', 'IT Project Manager', 'Network Administrator', 'Product Manager', 'Software Developer', 'Software Operations Engineer (DevOps)', 'Systems Administrator', 'Technical Support Specialist', 'User Experience Designer', 'User Experience Researcher'],
  Telecommunications: ['Call Centre Service Representative', 'Customer Service Manager', 'Customer Service Representative', 'Network Engineer'],
  'Transportation & Logistics': ['Air Cargo Agent', 'Bus Driver', 'Delivery Driver', 'Flight Attendant', 'Forklift Operator', 'Freight Forwarder', 'Logistics Coordinator', 'Pilot', 'Rail Operations Manager', 'Rail Traffic Controller', 'Railway Conductor', 'Ride-Share Driver', 'Taxi Driver', 'Train Driver', 'Truck Driver'],
  'Wholesale & Distribution': ['Butcher', 'Tobacco Store / Wholesale Owner', 'Vending Machine Operator Owner', 'Warehouse Associate', 'Warehouse Manager', 'Warehouse Supervisor'],
};

export interface ProvinceInfo {
  code: string;
  name: string;
  /** [city, first letter of its postal codes] */
  cities: [string, string][];
  areaCodes: string[];
}

export const PROVINCES: ProvinceInfo[] = [
  { code: 'AB', name: 'Alberta', cities: [['Calgary', 'T'], ['Edmonton', 'T'], ['Red Deer', 'T'], ['Lethbridge', 'T']], areaCodes: ['403', '587', '780', '825'] },
  { code: 'BC', name: 'British Columbia', cities: [['Vancouver', 'V'], ['Victoria', 'V'], ['Surrey', 'V'], ['Burnaby', 'V'], ['Kelowna', 'V']], areaCodes: ['604', '778', '236', '250'] },
  { code: 'MB', name: 'Manitoba', cities: [['Winnipeg', 'R'], ['Brandon', 'R'], ['Steinbach', 'R']], areaCodes: ['204', '431'] },
  { code: 'NB', name: 'New Brunswick', cities: [['Moncton', 'E'], ['Saint John', 'E'], ['Fredericton', 'E']], areaCodes: ['506'] },
  { code: 'NL', name: 'Newfoundland and Labrador', cities: [["St. John's", 'A'], ['Mount Pearl', 'A'], ['Corner Brook', 'A']], areaCodes: ['709'] },
  { code: 'NS', name: 'Nova Scotia', cities: [['Halifax', 'B'], ['Dartmouth', 'B'], ['Sydney', 'B'], ['Truro', 'B']], areaCodes: ['902', '782'] },
  { code: 'NT', name: 'Northwest Territories', cities: [['Yellowknife', 'X'], ['Hay River', 'X']], areaCodes: ['867'] },
  { code: 'NU', name: 'Nunavut', cities: [['Iqaluit', 'X'], ['Rankin Inlet', 'X']], areaCodes: ['867'] },
  { code: 'ON', name: 'Ontario', cities: [['Toronto', 'M'], ['Ottawa', 'K'], ['Mississauga', 'L'], ['Hamilton', 'L'], ['Brampton', 'L'], ['London', 'N'], ['Kitchener', 'N'], ['Sudbury', 'P']], areaCodes: ['416', '647', '437', '905', '289', '365', '613', '343', '519', '226', '705'] },
  { code: 'PE', name: 'Prince Edward Island', cities: [['Charlottetown', 'C'], ['Summerside', 'C']], areaCodes: ['902', '782'] },
  { code: 'QC', name: 'Quebec', cities: [['Montreal', 'H'], ['Laval', 'H'], ['Quebec City', 'G'], ['Gatineau', 'J'], ['Sherbrooke', 'J']], areaCodes: ['514', '438', '450', '579', '418', '581', '819', '873'] },
  { code: 'SK', name: 'Saskatchewan', cities: [['Saskatoon', 'S'], ['Regina', 'S'], ['Prince Albert', 'S']], areaCodes: ['306', '639'] },
  { code: 'YT', name: 'Yukon', cities: [['Whitehorse', 'Y'], ['Dawson City', 'Y']], areaCodes: ['867'] },
];

export interface FieldTypeInfo {
  value: FieldType;
  label: string;
  /** what the format box means for this field, if anything */
  formatHint?: string;
}

// The sign-up asks for: email → verification code → "What are you looking for?" (plain clicks) → first + last name.
export const FIELD_TYPES: FieldTypeInfo[] = [
  { value: 'none', label: '- recorded value / plain click' },
  { value: 'static', label: 'Static value' },
  { value: 'email', label: 'Email' },
  { value: 'otp', label: 'Verification code (from the email)', formatHint: 'digits in the code, e.g. 6' },
  { value: 'firstName', label: 'First name' },
  { value: 'lastName', label: 'Last name' },
];

/** Field types of the earlier sign-up form: no longer offered, but older flows that use them still run. */
export const LEGACY_FIELD_TYPES: FieldTypeInfo[] = [
  { value: 'confirmEmail', label: 'Confirm email' },
  { value: 'password', label: 'Password' },
  { value: 'confirmPassword', label: 'Confirm password' },
  { value: 'middleName', label: 'Middle name (optional)' },
  { value: 'eSignature', label: 'Electronic signature (first + last name)' },
  { value: 'dob', label: 'DOB (single field)', formatHint: 'MM/DD/YYYY' },
  { value: 'dobMonth', label: 'DOB – month', formatHint: 'MM | M | MMMM | MMM' },
  { value: 'dobDay', label: 'DOB – day', formatHint: 'DD | D' },
  { value: 'dobYear', label: 'DOB – year', formatHint: 'YYYY' },
  { value: 'mobile', label: 'Mobile number', formatHint: '##########' },
  { value: 'address1', label: 'Address line 1' },
  { value: 'address2', label: 'Address line 2 (optional)' },
  { value: 'city', label: 'City' },
  { value: 'province', label: 'Province', formatHint: 'name | code' },
  { value: 'postalCode', label: 'Postal code', formatHint: 'A1A 1A1 | A1A1A1' },
  { value: 'jobStatus', label: 'Job status' },
  { value: 'jobIndustry', label: 'Job industry' },
  { value: 'jobTitle', label: 'Job title' },
];

export const CHOICE_FIELDS: FieldType[] = ['jobStatus', 'jobIndustry', 'jobTitle', 'province', 'city', 'dobMonth', 'dobDay', 'dobYear'];
