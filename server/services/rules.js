import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import mammoth from 'mammoth';

const EDU_RANK = {
  高中: 1,
  中专: 1,
  大专: 2,
  专科: 2,
  本科: 3,
  硕士: 4,
  研究生: 4,
  博士: 5,
};

/**
 * Layer 1 Deterministic Verify Engine (0 Token, <1ms)
 * Strictly checks objective job hard constraints (NO age/gender/discriminatory criteria).
 */
export function runHardRulesVerify(candidate, jd) {
  const reasons = [];

  // 1. Education constraint
  const reqEduRank = EDU_RANK[jd.required_education] || 0;
  const candEduRank = EDU_RANK[candidate.education] || 0;
  if (reqEduRank > 0 && candEduRank > 0 && candEduRank < reqEduRank) {
    reasons.push(`学历不满足要求(需${jd.required_education}及以上，当前${candidate.education})`);
  }

  // 2. Minimum years of experience
  if (typeof jd.min_years === 'number' && typeof candidate.years_exp === 'number') {
    if (candidate.years_exp < jd.min_years) {
      reasons.push(`工作年限不足(需≥${jd.min_years}年，当前${candidate.years_exp}年)`);
    }
  }

  // 3. Work city constraint
  if (jd.city && candidate.city && !candidate.city.includes(jd.city) && !jd.city.includes(candidate.city)) {
    reasons.push(`工作城市不匹配(需${jd.city}，当前${candidate.city})`);
  }

  // 4. Salary budget ceiling (allow up to +15% negotiation margin before hard rejection)
  const hardSalaryCap = Math.round((jd.max_salary_k || 999) * 1.15);
  if (candidate.expected_salary_k && jd.max_salary_k && candidate.expected_salary_k > hardSalaryCap) {
    reasons.push(`期望薪资远超预算(预算上限${jd.max_salary_k}K，当前期望${candidate.expected_salary_k}K)`);
  }

  // 5. Must-have skills check (matches against skills list OR raw resume text, case-insensitive)
  const mustHave = Array.isArray(jd.must_have_skills) ? jd.must_have_skills : [];
  const haystack = `${(candidate.skills || []).join(' ')} ${candidate.raw_resume_text || ''}`.toLowerCase();
  const missingSkills = mustHave.filter((skill) => !haystack.includes(String(skill).toLowerCase()));
  if (missingSkills.length > 0) {
    reasons.push(`缺少必备技能: ${missingSkills.join(', ')}`);
  }

  return {
    passed: reasons.length === 0,
    reasons,
  };
}

/**
 * Extract raw text from uploaded PDF / DOCX / TXT file buffer
 */
export async function extractTextFromFile(file) {
  const originalName = file.originalname || 'resume.txt';
  const lower = originalName.toLowerCase();

  if (lower.endsWith('.pdf')) {
    const data = await pdfParse(file.buffer);
    return (data.text || '').trim();
  }
  if (lower.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return (result.value || '').trim();
  }
  return file.buffer.toString('utf-8').trim();
}

/**
 * Fast regex fallback extractor for basic fields when parsing raw text resumes
 */
export function heuristicExtractFields(text, fallbackName = '新候选人') {
  const phoneMatch = text.match(/1[3-9]\d{9}/);
  const emailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const eduMatch = text.match(/(博士|硕士|研究生|本科|大专|专科)/);
  const yearsMatch = text.match(/(\d+)\s*年(?:工作|研发|开发|测试|经验|前端|后端|AI)/);
  const salaryMatch = text.match(/(?:期望|薪资|月薪)[^\d]{0,6}(\d{1,2})\s*[kK千]/);
  const cityMatch = text.match(/(北京|上海|深圳|广州|杭州|成都|南京|武汉|西安|苏州)/);

  const knownSkills = [
    'Python', 'LLM', 'React', 'TypeScript', 'Vue', 'Node.js', 'Java', 'Go',
    '自动化测试', 'Playwright', 'Appium', 'Selenium', 'Pytest', 'RAG', 'Agent',
    'LangChain', 'FastAPI', 'Docker', 'SQL', 'ECharts', 'Tailwind', 'Next.js',
  ];
  const lower = text.toLowerCase();
  const skills = knownSkills.filter((s) => lower.includes(s.toLowerCase()));

  // Try to guess Chinese name from first line or "姓名：xxx"
  let name = fallbackName;
  const labeledName = text.match(/(?:姓名|名字)[：:\s]+([\u4e00-\u9fa5]{2,4})/);
  if (labeledName) {
    name = labeledName[1];
  } else {
    const firstLine = text.split(/\n/)[0]?.trim() || '';
    const leadingName = firstLine.match(/^([\u4e00-\u9fa5]{2,4})(?:[\s,，|]|$)/);
    if (leadingName) name = leadingName[1];
  }

  return {
    name,
    phone: phoneMatch ? phoneMatch[0] : '',
    email: emailMatch ? emailMatch[0] : `${name.toLowerCase()}@candidate.example.com`,
    education: eduMatch ? (eduMatch[1] === '研究生' ? '硕士' : eduMatch[1]) : '本科',
    years_exp: yearsMatch ? Number(yearsMatch[1]) : 2,
    city: cityMatch ? cityMatch[1] : '北京',
    expected_salary_k: salaryMatch ? Number(salaryMatch[1]) : 25,
    skills,
  };
}
