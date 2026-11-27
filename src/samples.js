// Synthetic statements (fictional people & providers) modeled on real hospital statement layouts.
export const SAMPLES = [
  {
    id: 'er-oon',
    label: 'ER visit, out-of-network doctor',
    text: `Provider: Riverside Emergency Physicians LLC
Statement Date: 10/02/2026
Patient: Maria Lopez        DOB: 04/17/1988
Address: 2214 Maple Ave, Apt 3B, Columbus, OH 43215
Phone: (614) 555-0182   Email: maria.lopez@example.com
Member ID: XKH448812309      Account #: RE-0099213
Network status: Out-of-network (non-participating) emergency physician group

Date        Code   Description                         Units   Amount
09/14/2026  99285  ER visit, high complexity             1    $1,840.00
09/14/2026  74177  CT abdomen & pelvis with contrast     1    $2,310.00
09/14/2026  74177  CT abdomen & pelvis with contrast     1    $2,310.00
09/14/2026  96374  IV push, single drug                  1      $295.00
09/14/2026  J2405  Ondansetron injection, per 1 mg       4       $48.00

Total Charges: $6,803.00
Insurance Paid: $1,912.40
Adjustments: $0.00
In-Network Cost-Sharing: $250.00
Amount Due: $4,890.60
Questions? Call billing at 1-800-555-0133. Maria Lopez, please pay by 11/01/2026.`,
  },
  {
    id: 'selfpay-gfe',
    label: 'Self-pay outpatient surgery vs. Good Faith Estimate',
    text: `Facility: Lakeview Surgical Center
Statement Date: 09/20/2026
Patient Name: Daniel Okafor     Date of Birth: 11/02/1979
Guarantor: Daniel Okafor
Address: 87 Birch Street, Dayton, OH 45402
Patient Account: LSC-771045
Coverage: Self-pay (uninsured) — Good Faith Estimate provided 08/30/2026

Date        Code   Description                         Units   Amount
09/08/2026  29881  Knee arthroscopy, meniscectomy        1    $4,950.00
09/08/2026  01400  Anesthesia, knee procedure            1    $1,380.00
09/08/2026  J0690  Cefazolin injection, 500 mg           2       $64.00
09/08/2026  L1830  Knee immobilizer, prefabricated       1      $315.00
09/08/2026  99070  Surgical supplies                     1      $720.00

Good Faith Estimate total: $6,100.00
Total Charges: $7,429.00
Patient Payments: $500.00
Amount Due: $6,929.00`,
  },
  {
    id: 'lab-math',
    label: 'Lab bill with an arithmetic error',
    text: `Provider: Summit Diagnostics Lab
Statement Date: 10/28/2026
Patient: Priya Natarajan    DOB: 1992-06-05
Phone: 937-555-0147
Member ID: QPA20931177    Claim #: SDL-55120
Network status: In-network

Date        Code   Description                         Units   Amount
10/03/2026  80053  Comprehensive metabolic panel         1      $186.00
10/03/2026  85025  Complete blood count w/ differential  1       $74.00
10/03/2026  83036  Hemoglobin A1C                        1       $92.00
10/03/2026  36415  Routine venipuncture                  1       $28.00

Total Charges: $380.00
Insurance Paid: $221.30
Adjustments: $96.40
Amount Due: $112.30`,
  },
];
