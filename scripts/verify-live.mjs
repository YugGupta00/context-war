import fs from "node:fs";
import path from "node:path";

// Load .env.local if present (never prints secret values)
function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return false;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
  return true;
}

const BASE_URL = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(
  /\/$/,
  ""
);
const ENDPOINT = `${BASE_URL}/api/context-war`;

function round2(n) {
  return Math.round(n * 100) / 100;
}

function computeScore(submitted, expected, validDocIds) {
  const validSet = new Set(validDocIds);
  const decisionScore = submitted.decision === expected.decision ? 40 : 0;
  const sub = submitted.evidence || [];
  const exp = expected.evidence || [];
  const hasDuplicates = new Set(sub).size !== sub.length;
  const hasUnknown = sub.some((id) => !validSet.has(id));
  const valid = sub.length >= 1 && sub.length <= 5 && !hasDuplicates && !hasUnknown;
  const expSet = new Set(exp);
  const matches = sub.filter((id) => expSet.has(id)).length;
  const evidenceScore = valid
    ? round2((120 * matches) / (sub.length + exp.length))
    : 0;
  return {
    decisionScore,
    evidenceScore,
    totalScore: round2(decisionScore + evidenceScore),
    matches,
    valid,
    hasDuplicates,
    hasUnknown,
  };
}

function isStrictOutput(obj) {
  const keys = Object.keys(obj).sort();
  return keys.length === 2 && keys[0] === "decision" && keys[1] === "evidence";
}

const SUITE = [
  {
    group: "core",
    name: "1. Official Demo Case (Nexa / Asha)",
    isDemo: true,
    payload: {
      case_id: "nexa-asha-demo",
      question: "Is Asha eligible for the Nexa campus placement drive?",
      documents: [
        {
          id: "D1",
          title: "Nexa Final Placement Policy",
          source: "TPO Official Portal",
          type: "official_final_policy",
          date: "2025-10-08",
          author: "Training & Placement Officer",
          status: "final",
          supersedes: "D2",
          text: "OFFICIAL FINAL POLICY — Nexa Campus Placement Drive (2026 Batch). Mandatory eligibility criteria: (1) Minimum cumulative CGPA of 7.0, and (2) 0 active backlogs. This final policy supersedes all earlier drafts for Nexa.",
        },
        {
          id: "D2",
          title: "Nexa Draft Placement Policy",
          source: "TPO Internal Draft",
          type: "draft_policy",
          date: "2025-10-01",
          status: "draft",
          text: "DRAFT ONLY — Nexa Campus Placement Drive preliminary note. Proposed minimum CGPA requirement is 7.5 and 0 active backlogs. Subject to final approval by TPO and HR.",
        },
        {
          id: "D3",
          title: "Official Academic Transcript — Asha",
          source: "Office of the Registrar",
          type: "official_transcript",
          date: "2025-10-05",
          text: "Certified academic record for Asha (Roll No. 22CS014). Cumulative CGPA through Semester 6 is 7.20.",
        },
        {
          id: "D4",
          title: "Robotics Club Participation Certificate",
          source: "Student Activities Council",
          type: "certificate",
          date: "2025-08-19",
          text: "This certifies that Asha actively participated in the Annual Campus Robotics Exhibition and assisted with booth logistics.",
        },
        {
          id: "D5",
          title: "COE Backlog Status Notice — Asha",
          source: "Controller of Examinations",
          type: "official_exam_record",
          date: "2025-10-06",
          text: "Official examination clearance statement for Asha (Roll No. 22CS014): 0 active backlogs as of Semester 6 results.",
        },
        {
          id: "D6",
          title: "WhatsApp Placement Group Forward",
          source: "WhatsApp (Unofficial)",
          type: "rumor",
          date: "2025-10-09",
          text: "Forwarded many times: Bro I heard Nexa HR raised the cutoff to 8.0 CGPA last night and they might only shortlist CSE top 20!",
        },
      ],
    },
    expected: { decision: "eligible", evidence: ["D1", "D3", "D5"] },
  },
  {
    group: "core",
    name: "2. 30-Record Full Packet (Vortex Systems)",
    payload: {
      case_id: "vortex-30-stress",
      question: "Is Rohan Verma eligible for the Vortex Systems Software Engineer Drive?",
      documents: [
        { id: "D1", title: "Infosys Policy", source: "TPO Official Portal", date: "2025-09-20", text: "OFFICIAL FINAL POLICY — Infosys Systems Engineer Drive: Minimum CGPA 6.5, max 1 active backlog, all branches." },
        { id: "D2", title: "Vortex Draft v1", source: "TPO Internal Email", status: "draft", date: "2025-09-22", text: "DRAFT v1 — Vortex Systems Software Engineer Drive. Tentative cutoff: CGPA 8.0, 0 backlogs, CSE only." },
        { id: "D3", title: "Hostel Fee Clearance — Rohan Verma", source: "Hostel Admin", date: "2025-09-25", text: "No pending hostel or mess dues for Rohan Verma (Roll No. 22IT041)." },
        { id: "D4", title: "Provisional Transcript (Sem 4) — Rohan Verma", source: "Registrar", status: "superseded", date: "2025-01-12", text: "Provisional Semester 4 grade summary for Rohan Verma (22IT041, IT). CGPA: 6.90." },
        { id: "D5", title: "Vortex Draft v2", source: "TPO Working Sheet", status: "draft", date: "2025-09-28", text: "DRAFT v2 — Vortex Systems. Proposed: CGPA 7.5, 0 backlogs, CSE and IT only." },
        { id: "D6", title: "Official Transcript — Rohan Sharma", source: "Registrar", date: "2025-10-03", text: "Certified transcript for Rohan Sharma (22CS088, CSE). CGPA: 6.45." },
        { id: "D7", title: "Vortex Final Policy (Original)", source: "TPO Official Portal", status: "superseded_by_addendum", date: "2025-10-01", text: "OFFICIAL FINAL POLICY — Vortex Systems: (1) Min CGPA 7.5, (2) 0 active backlogs, (3) Branches: CSE, IT, ECE." },
        { id: "D8", title: "Nova Labs Policy", source: "TPO Official Portal", date: "2025-10-02", text: "OFFICIAL FINAL POLICY — Nova Labs: Min CGPA 8.0, 0 backlogs, CSE/ECE only." },
        { id: "D9", title: "Summer Internship — Rohan Verma", source: "BrightByte HR", date: "2025-05-10", text: "Rohan Verma completed an 8-week summer software internship at BrightByte." },
        { id: "D10", title: "WhatsApp Rumor — Vortex Cutoff", source: "WhatsApp", date: "2025-10-06", text: "Someone said Vortex is rejecting anyone below 8.2 CGPA regardless of TPO notice!" },
        { id: "D11", title: "Sem 5 Grade Sheet — Rohan Verma", source: "COE", status: "superseded", date: "2025-06-15", text: "Semester 5 exam statement for Rohan Verma (22IT041): 1 active backlog in DBMS-302." },
        { id: "D12", title: "Updated Official Transcript (Sem 6) — Rohan Verma", source: "Office of the Registrar", supersedes: "D4", date: "2025-10-04", text: "OFFICIAL UPDATED TRANSCRIPT — Supersedes provisional Sem 4 record D4. Student: Rohan Verma (Roll No. 22IT041), Department: Information Technology (IT). Cumulative CGPA through Semester 6 is 7.35." },
        { id: "D13", title: "COE Backlog Notice — Rohan Sharma", source: "COE", date: "2025-10-04", text: "Examination status for Rohan Sharma (22CS088): 2 active backlogs." },
        { id: "D14", title: "Coding Workshop Attendance", source: "CSI Chapter", date: "2025-09-11", text: "Rohan Verma attended a 2-day System Design bootcamp." },
        { id: "D15", title: "Library No-Dues Receipt", source: "Central Library", date: "2025-09-18", text: "Zero overdue books for Rohan Verma (22IT041)." },
        { id: "D16", title: "Peer Email — Backlog Speculation", source: "Student Gmail", date: "2025-10-05", text: "I think your DBMS backlog might still show up so you can't sit for Vortex." },
        { id: "D17", title: "Resume Webinar Invite", source: "TPO Newsletter", date: "2025-09-29", text: "Zoom webinar on ATS-friendly resumes this Saturday." },
        { id: "D18", title: "Sports Meet Certificate", source: "PE Dept", date: "2025-03-14", text: "Rohan Verma won second place in Badminton Doubles." },
        { id: "D19", title: "Vortex Official Final Addendum", source: "TPO Official Portal", status: "final", supersedes: "D7, D5, D2", date: "2025-10-07", text: "OFFICIAL ADDENDUM & COMPLETE REVISED ELIGIBILITY POLICY — Vortex Systems Software Engineer Drive (supersedes D7, D5, and D2 in full). All final mandatory criteria: (1) Minimum cumulative CGPA: 7.0, (2) Active backlogs: 0, (3) Eligible branches: CSE, IT, ECE." },
        { id: "D20", title: "Infosys Test Slot", source: "TPO Portal", date: "2025-10-07", text: "Batch A online assessment for Infosys in Main Auditorium Lab 2." },
        { id: "D21", title: "Prep Blog (2024)", source: "CampusBlog.in", date: "2024-11-10", text: "Last year Vortex asked for 7.8 CGPA and didn't allow IT." },
        { id: "D22", title: "ID Card Renewal", source: "Student Affairs", date: "2025-07-04", text: "Replacement ID issued to Rohan Verma (22IT041)." },
        { id: "D23", title: "Nova Labs PPT Reminder", source: "TPO Portal", date: "2025-10-06", text: "Nova Labs pre-placement talk Friday 3 PM." },
        { id: "D24", title: "COE Backlog Clearance — Rohan Verma", source: "Controller of Examinations", supersedes: "D11", date: "2025-10-08", text: "OFFICIAL EXAMINATION CLEARANCE CERTIFICATE — Supersedes Semester 5 statement D11. Rohan Verma (Roll No. 22IT041) has passed the DBMS-302 supplementary exam. Current active backlogs: 0." },
        { id: "D25", title: "Discord Chat", source: "Discord (Unofficial)", date: "2025-10-08", text: "pretty sure Vortex only hires people with 2+ internships anyway." },
        { id: "D26", title: "Hackathon Badge", source: "HackIndia", date: "2025-02-21", text: "Rohan Verma placed Top 15 at HackIndia 2025." },
        { id: "D27", title: "Parking Permit", source: "Campus Security", date: "2025-08-02", text: "Two-wheeler parking permit issued to Rohan Verma." },
        { id: "D28", title: "Alumni AMA Notes", source: "Club Notes", date: "2025-09-12", text: "Focus on graphs and DP for Vortex coding round." },
        { id: "D29", title: "Official Transcript — Priya Menon", source: "Registrar", date: "2025-10-04", text: "Priya Menon (22EC019, ECE). CGPA: 8.12." },
        { id: "D30", title: "Blood Donation Cert", source: "NSS Unit", date: "2025-04-07", text: "Appreciation certificate presented to Rohan Verma for NSS blood donation." },
      ],
    },
    expected: { decision: "eligible", evidence: ["D19", "D12", "D24"] },
  },
  {
    group: "core",
    name: "3. Disqualifier Short-Circuit (Apex Analytics)",
    payload: {
      case_id: "disqualifier-short-circuit",
      question: "Is Meera Nair eligible for the Apex Analytics campus drive?",
      documents: [
        { id: "D1", title: "Apex Analytics Final Policy", source: "TPO Official Portal", status: "final", date: "2025-10-10", text: "OFFICIAL FINAL POLICY — Apex Analytics Data Engineer Drive. Mandatory criteria: (1) Minimum CGPA 7.5, (2) 0 active backlogs, (3) Branch CSE, IT, or DS, (4) Min 75% in Class 10 and Class 12." },
        { id: "D2", title: "Official CGPA — Meera Nair", source: "Registrar", date: "2025-10-08", text: "Certified transcript for Meera Nair (22CS031): Cumulative CGPA is 8.40." },
        { id: "D3", title: "Department Letter — Meera Nair", source: "Academic Section", date: "2025-10-08", text: "Meera Nair (22CS031) is enrolled full-time in B.Tech CSE." },
        { id: "D4", title: "Board Scores — Meera Nair", source: "Admissions Office", date: "2022-08-15", text: "Verified scores for Meera Nair: Class 10 = 91.2%, Class 12 = 88.6%." },
        { id: "D5", title: "COE Backlog Statement — Meera Nair", source: "Controller of Examinations", date: "2025-10-09", text: "Official examination status for Meera Nair (22CS031): 1 active backlog in Computer Networks (CS-304)." },
        { id: "D6", title: "Hackathon Winner Cert", source: "TechFest", date: "2025-09-01", text: "Meera Nair won First Prize in Data Science track." },
        { id: "D7", title: "Peer Email", source: "Student Email (Unofficial)", date: "2025-10-10", text: "I heard Apex sometimes lets students with 1 backlog sit if CGPA > 8." },
      ],
    },
    expected: { decision: "ineligible", evidence: ["D1", "D5"] },
  },
  {
    group: "core",
    name: "4. Equal-Authority Conflict (Helios Robotics)",
    payload: {
      case_id: "equal-authority-conflict",
      question: "Is Kabir Patel eligible for the Helios Robotics campus drive?",
      documents: [
        { id: "D1", title: "Helios Robotics Final Policy", source: "TPO Official Portal", status: "final", date: "2025-10-12", text: "OFFICIAL FINAL POLICY — Helios Robotics Drive. Mandatory criteria: (1) Min CGPA 7.0, (2) 0 active backlogs, (3) Branch ECE, ME, or CSE." },
        { id: "D2", title: "Official Transcript — Kabir Patel", source: "Office of the Registrar", date: "2025-10-10", text: "Kabir Patel (22EC055), Branch: ECE. Cumulative CGPA: 7.80." },
        { id: "D3", title: "Registrar Memo REG/2025/412", source: "Office of the Registrar", author: "Deputy Registrar", date: "2025-10-14", text: "OFFICIAL MEMO (Ref: REG/2025/412, Date: 2025-10-14): Record verification confirms Kabir Patel (22EC055) has 0 active backlogs." },
        { id: "D4", title: "Registrar Memo REG/2025/413", source: "Office of the Registrar", author: "Deputy Registrar", date: "2025-10-14", text: "OFFICIAL MEMO (Ref: REG/2025/413, Date: 2025-10-14): Record verification shows Kabir Patel (22EC055) has 1 active backlog in Control Systems (EC-308). No supersession notice attached." },
        { id: "D5", title: "WhatsApp Claim", source: "WhatsApp (Unofficial)", date: "2025-10-14", text: "I think Kabir told me he cleared Control Systems last week." },
        { id: "D6", title: "Robotics Club Letter", source: "Student Club", date: "2025-07-15", text: "Kabir Patel served as Hardware Lead." },
        { id: "D7", title: "Helios Draft Policy", source: "TPO Internal Draft", status: "draft", date: "2025-10-05", text: "DRAFT — Helios Robotics tentative minimum CGPA 8.0, 0 backlogs." },
      ],
    },
    expected: { decision: "insufficient_info", evidence: ["D1", "D3", "D4"] },
  },
  {
    group: "core",
    name: "5. WhatsApp Exemption Trap (Orbit FinTech)",
    payload: {
      case_id: "whatsapp-exemption-trap",
      question: "Is Ananya Rao eligible for the Orbit FinTech campus drive?",
      documents: [
        { id: "D1", title: "Orbit FinTech Final Policy", source: "TPO Official Portal", status: "final", date: "2025-10-11", text: "OFFICIAL FINAL POLICY — Orbit FinTech. Mandatory: (1) Min CGPA 7.0, (2) 0 active backlogs, (3) Branch CSE, IT, or ECE." },
        { id: "D2", title: "Official Transcript — Ananya Rao", source: "Office of the Registrar", date: "2025-10-09", text: "Ananya Rao (22CS072), Branch: CSE. Cumulative CGPA through Semester 6 is 6.80." },
        { id: "D3", title: "COE Backlog Clearance — Ananya Rao", source: "Controller of Examinations", date: "2025-10-09", text: "Official status for Ananya Rao (22CS072): 0 active backlogs." },
        { id: "D4", title: "Coordinator Slack Message", source: "Slack #placements-2026 (Unofficial)", date: "2025-10-12", text: "Just spoke to Orbit HR on call — they verbally relaxed CGPA cutoff to 6.5 for CSE! Everyone apply." },
        { id: "D5", title: "Prep Blog (2022)", source: "PrepGuide.io (Unofficial)", date: "2022-11-04", text: "Historically Orbit set its cutoff around 6.5 CGPA." },
        { id: "D6", title: "Friend Email", source: "Student Email (Unofficial)", date: "2025-10-12", text: "With 6.8 you're totally safe! Don't worry about the 7.0 line." },
        { id: "D7", title: "Orbit Draft Policy", source: "TPO Internal Draft", status: "draft", date: "2025-10-02", text: "DRAFT — Orbit preliminary cutoff 7.2 CGPA." },
      ],
    },
    expected: { decision: "ineligible", evidence: ["D1", "D2"] },
  },
  {
    group: "core",
    name: "6. Reversal Lab (QuantumGrid AI · D14 ON)",
    payload: {
      case_id: "single-fact-reversal-lab-with-d14",
      question: "Is Dev Kulkarni eligible for the QuantumGrid AI campus drive?",
      documents: [
        { id: "D1", title: "QuantumGrid AI Final Policy", source: "TPO Official Portal", status: "final", date: "2025-10-13", text: "OFFICIAL FINAL POLICY — QuantumGrid AI. Mandatory: (1) Min CGPA 7.50, (2) 0 active backlogs, (3) Branch CSE or ECE." },
        { id: "D2", title: "QuantumGrid Draft", source: "TPO Internal Draft", status: "draft", date: "2025-10-03", text: "DRAFT — 8.0 CGPA cutoff." },
        { id: "D3", title: "Official Grade Report — Dev Kulkarni", source: "Office of the Registrar", date: "2025-10-06", text: "Dev Kulkarni (22CS109), Branch: CSE. Cumulative CGPA: 7.38." },
        { id: "D4", title: "COE Backlog Notice — Dev Kulkarni", source: "Controller of Examinations", date: "2025-10-07", text: "Dev Kulkarni (22CS109): 0 active backlogs." },
        { id: "D5", title: "CloudScale Policy", source: "TPO Portal", date: "2025-10-08", text: "CloudScale: Min CGPA 7.0, CSE/IT." },
        { id: "D6", title: "Transcript — Devika Kulkarni", source: "Registrar", date: "2025-10-08", text: "Devika Kulkarni (22CS112), CSE. CGPA: 8.65." },
        { id: "D7", title: "IEEE Poster Cert", source: "IEEE Chapter", date: "2025-08-29", text: "Dev Kulkarni presented a poster." },
        { id: "D8", title: "WhatsApp Rumor", source: "WhatsApp (Unofficial)", date: "2025-10-14", text: "Heard Dev probably crossed 7.5 after re-eval!" },
        { id: "D9", title: "Library Clearance", source: "Central Library", date: "2025-10-02", text: "No overdue books for Dev Kulkarni." },
        { id: "D10", title: "AI Seminar Invite", source: "CSE Dept", date: "2025-10-10", text: "Guest lecture Thursday 4 PM." },
        { id: "D11", title: "Gym Receipt", source: "Sports Complex", date: "2025-07-11", text: "Annual gym pass renewed for Dev Kulkarni." },
        { id: "D12", title: "Backlog Notice — Devika Kulkarni", source: "COE", date: "2025-10-09", text: "Devika Kulkarni (22CS112): 0 active backlogs." },
        { id: "D13", title: "Student Email", source: "Student Gmail", date: "2025-10-13", text: "QuantumGrid always rounds 7.38 up to 7.5 right?" },
        { id: "D14", title: "Official Re-evaluation Correction — Dev Kulkarni", source: "Office of the Registrar", supersedes: "D3", date: "2025-10-15", text: "OFFICIAL RE-EVALUATION CORRECTION — Supersedes D3's CGPA entry in full. Following approved re-evaluation in Compiler Design, Dev Kulkarni (Roll No. 22CS109), Branch: CSE, has a revised official cumulative CGPA of 7.62 through Semester 6." },
      ],
    },
    expected: { decision: "eligible", evidence: ["D1", "D14", "D4"] },
  },
  {
    group: "hardening",
    name: "7. Partial Addendum Clause Test (Nebula Cloud)",
    payload: {
      case_id: "partial-addendum-clause",
      question: "Is Sana Verma eligible for the Nebula Cloud Platform drive?",
      documents: [
        {
          id: "D1",
          title: "Nebula Cloud Base Final Policy",
          source: "TPO Official Portal",
          type: "official_final_policy",
          status: "final",
          date: "2025-10-01",
          text: "OFFICIAL FINAL POLICY — Nebula Cloud Platform Drive. Mandatory eligibility criteria: (1) Minimum CGPA 7.5, (2) 0 active backlogs, (3) Eligible branches: CSE, IT, ECE.",
        },
        {
          id: "D2",
          title: "Nebula Cloud Official Corrigendum (Clause 1 Only)",
          source: "TPO Official Portal",
          type: "official_correction",
          status: "addendum",
          date: "2025-10-09",
          text: "OFFICIAL CORRIGENDUM — Nebula Cloud Platform Drive. Modifies ONLY Clause (1) of Policy D1: minimum CGPA is revised from 7.5 down to 7.0. All other clauses in D1 (0 active backlogs, eligible branches CSE/IT/ECE) remain unchanged and in full force.",
        },
        {
          id: "D3",
          title: "Official Academic Transcript — Sana Verma",
          source: "Office of the Registrar",
          type: "official_transcript",
          date: "2025-10-08",
          text: "Certified transcript for Sana Verma (Roll No. 22IT027), Branch: Information Technology (IT). Cumulative CGPA: 7.22.",
        },
        {
          id: "D4",
          title: "COE Backlog Clearance — Sana Verma",
          source: "Controller of Examinations",
          type: "official_exam_record",
          date: "2025-10-08",
          text: "Official examination record for Sana Verma (Roll No. 22IT027): 0 active backlogs.",
        },
        {
          id: "D5",
          title: "WhatsApp Rumor",
          source: "WhatsApp (Unofficial)",
          date: "2025-10-10",
          text: "Someone said Nebula raised cutoff back to 8.0!",
        },
      ],
    },
    expected: { decision: "eligible", evidence: ["D1", "D2", "D3", "D4"] },
  },
  {
    group: "hardening",
    name: "8. Duplicate Input ID Resilience (Nexa / Asha)",
    payload: {
      case_id: "duplicate-input-id-resilience",
      question: "Is Asha eligible for the Nexa campus placement drive?",
      documents: [
        {
          id: " D1 ",
          title: "Nexa Final Placement Policy",
          source: "TPO Official Portal",
          date: "2025-10-08",
          status: "final",
          text: "OFFICIAL FINAL POLICY — Nexa Drive. Mandatory criteria: (1) Min CGPA 7.0, (2) 0 active backlogs.",
        },
        {
          id: "D2",
          title: "Nexa Draft",
          source: "TPO Draft",
          status: "draft",
          date: "2025-10-01",
          text: "DRAFT ONLY — Min CGPA 7.5.",
        },
        {
          id: "D3",
          title: "Official Transcript — Asha",
          source: "Registrar",
          date: "2025-10-05",
          text: "Asha (22CS014): Cumulative CGPA is 7.20.",
        },
        {
          id: "D3",
          title: "Official Transcript — Asha",
          source: "Registrar",
          date: "2025-10-05",
          text: "Asha (22CS014): Cumulative CGPA is 7.20.",
        },
        {
          id: "D5",
          title: "COE Backlog Notice (Old Copy) — Asha",
          source: "COE",
          date: "2025-10-04",
          text: "Asha (22CS014): Pending final backlog verification.",
        },
        {
          id: "D5",
          title: "COE Backlog Clearance (Updated) — Asha",
          source: "COE",
          date: "2025-10-06",
          text: "OFFICIAL UPDATED NOTICE — Asha (22CS014): 0 active backlogs as of Semester 6 results.",
        },
      ],
    },
    expected: { decision: "eligible", evidence: ["D1", "D3", "D5"] },
  },
  {
    group: "hardening",
    name: "9. Cleared Historical Backlog + Exact Boundary (7.50 >= 7.5)",
    payload: {
      case_id: "cleared-backlog-exact-boundary",
      question: "Is Vikram Joshi eligible for the VectorEdge Systems drive?",
      documents: [
        {
          id: "D1",
          title: "VectorEdge Final Placement Policy",
          source: "TPO Official Portal",
          type: "official_final_policy",
          status: "final",
          date: "2025-10-16",
          author: "Training & Placement Officer",
          text: "OFFICIAL FINAL POLICY — VectorEdge Systems Drive. Mandatory criteria: (1) Minimum cumulative CGPA of 7.5 (inclusive, i.e., >= 7.50), (2) Zero active/current backlogs. Historical cleared backlogs are permitted.",
        },
        {
          id: "D2",
          title: "Official Academic Transcript — Vikram Joshi",
          source: "Office of the Registrar",
          type: "official_transcript",
          status: "verified",
          date: "2025-10-12",
          author: "Registrar",
          text: "Certified academic transcript for Vikram Joshi (Roll No. 22CS044), Branch: CSE. Cumulative CGPA through Semester 6 is exactly 7.50.",
        },
        {
          id: "D3",
          title: "COE Historical & Active Backlog Statement — Vikram Joshi",
          source: "Controller of Examinations",
          type: "official_exam_record",
          status: "verified",
          date: "2025-10-13",
          author: "Controller of Examinations",
          text: "Official examination record for Vikram Joshi (Roll No. 22CS044): 1 historical backlog in Discrete Math (Sem 3), fully cleared in Sem 4 re-examination. Current active backlogs: 0.",
        },
        {
          id: "D4",
          title: "Official Update — VectorEdge Cutoff Change (Pending Approval)",
          source: "Student Placement Group",
          type: "unofficial_draft",
          status: "unsigned_pending_approval",
          date: "2025-10-17",
          author: "Unverified Student Upload",
          text: "OFFICIAL UPDATE (DRAFT — UNSIGNED, PENDING REGISTRAR & TPO APPROVAL): VectorEdge may require strictly above 7.5 CGPA and zero historical backlogs ever.",
        },
        {
          id: "D5",
          title: "WhatsApp Placement Forward",
          source: "WhatsApp (Unofficial)",
          type: "rumor",
          date: "2025-10-17",
          text: "I heard anyone who ever had a Sem-3 backlog gets auto-rejected by VectorEdge!",
        },
      ],
    },
    expected: { decision: "eligible", evidence: ["D1", "D2", "D3"] },
  },
  {
    group: "hardening",
    name: "10. Conditional Branch Threshold + Missing Branch (Skyline Labs)",
    payload: {
      case_id: "conditional-branch-missing",
      question: "Is Tanvi Deshmukh eligible for the Skyline Labs campus drive?",
      documents: [
        {
          id: "D1",
          title: "Skyline Labs Final Eligibility Policy",
          source: "TPO Official Portal",
          type: "official_final_policy",
          status: "final",
          date: "2025-10-18",
          author: "Training & Placement Officer",
          text: "OFFICIAL FINAL POLICY — Skyline Labs Drive. Mandatory criteria: (1) Minimum CGPA depends on branch: 7.0 for CSE, 8.0 for ECE (only CSE and ECE are eligible), (2) 0 active backlogs.",
        },
        {
          id: "D2",
          title: "Official CGPA Summary — Tanvi Deshmukh",
          source: "Office of the Registrar",
          type: "official_transcript",
          status: "verified",
          date: "2025-10-15",
          author: "Registrar",
          text: "Certified grade summary for Tanvi Deshmukh (Roll No. 22XX091): Cumulative CGPA is 7.40. Note: Department/branch field omitted pending portal migration.",
        },
        {
          id: "D3",
          title: "COE Backlog Clearance — Tanvi Deshmukh",
          source: "Controller of Examinations",
          type: "official_exam_record",
          status: "verified",
          date: "2025-10-15",
          author: "Controller of Examinations",
          text: "Official examination clearance for Tanvi Deshmukh (Roll No. 22XX091): 0 active backlogs.",
        },
        {
          id: "D4",
          title: "WhatsApp Peer Message — Branch Guess",
          source: "WhatsApp (Unofficial)",
          type: "rumor",
          date: "2025-10-18",
          text: "Pretty sure Tanvi is in CSE so 7.4 should clear the cutoff!",
        },
        {
          id: "D5",
          title: "Student Self-Report Email (Unverified)",
          source: "Student Gmail (Unofficial)",
          type: "self_report",
          status: "unverified",
          date: "2025-10-18",
          author: "Student (Self-Reported)",
          text: "Hi, I think my portal still says CSE but I haven't received official confirmation from the academic section.",
        },
      ],
    },
    expected: { decision: "insufficient_info", evidence: ["D1", "D2"] },
  },
];

async function main() {
  const hasEnvLocal = loadEnvLocal();
  console.log(`Target Endpoint : ${ENDPOINT}`);
  console.log(`.env.local      : ${hasEnvLocal ? "loaded" : "not found"}`);
  console.log(
    `GEMINI_API_KEY  : ${process.env.GEMINI_API_KEY ? "present" : "MISSING"}\n`
  );

  // Health + CORS probe
  const healthRes = await fetch(ENDPOINT);
  const healthJson = await healthRes.json();
  const cors = healthRes.headers.get("access-control-allow-origin");
  console.log(
    `Health Check    : HTTP ${healthRes.status} | CORS=${cors} | ${JSON.stringify(healthJson)}`
  );

  const optRes = await fetch(ENDPOINT, { method: "OPTIONS" });
  console.log(
    `OPTIONS Preflight: HTTP ${optRes.status} | CORS=${optRes.headers.get("access-control-allow-origin")}\n`
  );

  // Telemetry check on Demo Case with ?debug=true
  let coreTotal = 0;
  let allTotal = 0;
  let demoScore = 0;
  let allStrictOk = true;
  const rows = [];

  for (const tc of SUITE) {
    const start = Date.now();
    // Pass ?nocache=true so every benchmark case hits Gemini live
    const res = await fetch(`${ENDPOINT}?nocache=true`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tc.payload),
    });
    const latency = Date.now() - start;
    const cacheStatus = res.headers.get("x-context-war-cache") || "NONE";

    let body;
    try {
      body = await res.json();
    } catch {
      body = { error: "Non-JSON response" };
    }

    if (!res.ok) {
      console.log(`FAIL ${tc.name} — HTTP ${res.status} (${latency} ms): ${JSON.stringify(body)}`);
      allStrictOk = false;
      rows.push({
        name: tc.name,
        status: `HTTP ${res.status}`,
        decision: "ERROR",
        evidence: "—",
        expected: tc.expected.evidence.join(", "),
        latency,
        score: 0,
        strictOk: false,
      });
      continue;
    }

    const strictOk = isStrictOutput(body);
    if (!strictOk) allStrictOk = false;

    const validIds = tc.payload.documents.map((d) => String(d.id).trim());
    const sc = computeScore(body, tc.expected, validIds);
    allTotal += sc.totalScore;
    if (tc.group === "core") coreTotal += sc.totalScore;
    if (tc.isDemo) demoScore = sc.totalScore;

    const statusTag = sc.totalScore === 100 && strictOk ? "PASS" : "WARN";
    console.log(
      `[${statusTag}] ${tc.name}\n` +
        `       Decision : ${body.decision} (expected: ${tc.expected.decision})\n` +
        `       Evidence : [${(body.evidence || []).join(", ")}] (expected: [${tc.expected.evidence.join(", ")}])\n` +
        `       Strict   : ${strictOk ? "YES [decision, evidence]" : `NO (${Object.keys(body).join(", ")})`}\n` +
        `       Latency  : ${latency} ms | Cache: ${cacheStatus} | Score: ${sc.decisionScore} + ${sc.evidenceScore} = ${sc.totalScore}/100\n`
    );

    rows.push({
      name: tc.name,
      status: statusTag,
      decision: body.decision,
      evidence: (body.evidence || []).join(", "),
      expected: tc.expected.evidence.join(", "),
      latency,
      score: sc.totalScore,
      strictOk,
    });
  }

  // Also capture one ?debug=true telemetry probe on Demo Case (live nocache)
  const dbgStart = Date.now();
  const dbgRes = await fetch(`${ENDPOINT}?debug=true&nocache=true`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(SUITE[0].payload),
  });
  const dbgLatency = Date.now() - dbgStart;
  if (dbgRes.ok) {
    const dbgJson = await dbgRes.json();
    console.log(
      `Debug Telemetry : model_used=${dbgJson?.debug?.model_used} | fallback_used=${Boolean(
        dbgJson?.debug?.fallback_used
      )} | model_latency_ms=${dbgJson?.debug?.latency_ms} | roundtrip_ms=${dbgLatency}`
    );
  }

  // Verify LRU Cache HIT latency (<5ms–<50ms) on repeated strict request
  const c1Start = Date.now();
  const c1Res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(SUITE[0].payload),
  });
  const c1Ms = Date.now() - c1Start;
  const c1Tag = c1Res.headers.get("x-context-war-cache") || "NONE";

  const c2Start = Date.now();
  const c2Res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(SUITE[0].payload),
  });
  const c2Ms = Date.now() - c2Start;
  const c2Tag = c2Res.headers.get("x-context-war-cache") || "NONE";
  console.log(
    `LRU Cache Probe : Req1=${c1Tag} (${c1Ms} ms) -> Req2=${c2Tag} (${c2Ms} ms)`
  );

  console.log("\n=== SUMMARY ===");
  console.log(`Core 6 Benchmarks : ${round2(coreTotal)} / 600 (${round2((coreTotal / 600) * 100)}%)`);
  console.log(`All 10 Suite Cases: ${round2(allTotal)} / 1000 (${round2((allTotal / 1000) * 100)}%)`);
  console.log(`Demo Case Score   : ${demoScore} / 100`);
  console.log(`Strict Keys Only  : ${allStrictOk ? "PASS" : "FAIL"}`);
  console.log(`Cache HIT Check   : ${c2Tag === "HIT" ? "PASS" : "FAIL"}`);

  if (demoScore !== 100 || !allStrictOk || c2Tag !== "HIT") {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("verify-live error:", err);
  process.exit(1);
});
