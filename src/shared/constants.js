/**
 * Shared constants and default configuration (ESM - used by Service Worker, Popup, Options)
 */

export const STORAGE_KEY = 'ibt_settings_v1';

export const DEFAULT_SETTINGS = {
  // Translation direction: 'auto' (EN <-> ZH), 'en2zh', 'zh2en'
  direction: 'auto',
  // Active translation engine: 'google' | 'openai' | 'deepl'
  engine: 'google',
  // Display mode: 'bilingual' | 'only-translation'
  displayMode: 'bilingual',
  // Bilingual visual theme: 'border-left' | 'dashed' | 'highlight' | 'clean' | 'weak' | 'blur'
  translationStyle: 'border-left',
  // Accent color for styles
  accentColor: '#3b82f6',
  // Translation scope: 'smart' (main content + readable blocks) | 'full' (all readable elements)
  scope: 'smart',
  // UI toggles
  showFloatingBall: true,
  floatingBallTop: 55, // percentage from top (10 - 90)
  enableSelectionTranslate: true,
  selectionTriggerMode: 'icon', // 'icon' (click bubble) | 'instant' (auto popup)
  hoverHotkey: 'Alt', // 'Alt' | 'Control' | 'Shift' | 'None'
  // Performance
  concurrency: 3,
  // OpenAI-compatible LLM configuration
  openai: {
    baseUrl: 'https://api.deepseek.com/v1/chat/completions',
    apiKey: '',
    model: 'deepseek-chat',
    promptStyle: 'natural', // 'natural' | 'academic' | 'concise' | 'tech'
    customPrompt: ''
  },
  // DeepL configuration
  deepl: {
    apiKey: ''
  },
  // Domain rules
  alwaysTranslateDomains: [],
  neverTranslateDomains: []
};

export const ENGINE_OPTIONS = [
  {
    id: 'google',
    name: 'Google 翻译（免费免配置）',
    shortName: 'Google 免费',
    description: '开箱即用，无需 API Key，响应迅速，适合日常浏览'
  },
  {
    id: 'openai',
    name: 'AI 大模型（OpenAI 兼容接口）',
    shortName: 'AI 大模型',
    description: '支持 DeepSeek、OpenAI、硅基流动、OpenRouter、Ollama 等，译文最自然地道'
  },
  {
    id: 'deepl',
    name: 'DeepL API',
    shortName: 'DeepL',
    description: '专业级神经机器翻译，支持 Free 与 Pro API Key'
  }
];

export const OPENAI_PRESETS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1/chat/completions',
    model: 'deepseek-chat'
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini'
  },
  {
    id: 'siliconflow',
    name: '硅基流动 (SiliconFlow)',
    baseUrl: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'Qwen/Qwen2.5-7B-Instruct'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'google/gemini-2.0-flash-001'
  },
  {
    id: 'ollama',
    name: 'Ollama 本地模型',
    baseUrl: 'http://localhost:11434/v1/chat/completions',
    model: 'qwen2.5:7b'
  }
];

export const STYLE_OPTIONS = [
  {
    id: 'border-left',
    name: '经典左竖线',
    description: '译文左侧带精致强调竖线，层次清晰（推荐）'
  },
  {
    id: 'dashed',
    name: '虚线下划线',
    description: '译文底部柔和虚线装饰，适合长文阅读'
  },
  {
    id: 'highlight',
    name: '柔和背景块',
    description: '浅色圆角高亮卡片包裹译文，醒目易扫读'
  },
  {
    id: 'clean',
    name: '纯净双语',
    description: '无多余装饰，仅通过柔和色差区分原文与译文'
  },
  {
    id: 'weak',
    name: '弱化译文',
    description: '译文略浅略小，保留原文视觉重心'
  },
  {
    id: 'blur',
    name: '模糊学习模式',
    description: '译文默认模糊，鼠标悬停即刻清晰显示'
  }
];

export const PROMPT_STYLES = {
  natural: '自然流畅、地道准确，符合目标语言母语表达习惯，避免生硬机翻腔。',
  academic: '严谨专业、措辞规范，适合学术论文、研究报告与深度文章。',
  concise: '简明扼要、直击重点，适合新闻资讯与快速浏览。',
  tech: '面向软件工程与技术文档，保留专有名词、API 名称、代码标识符与常见技术术语。'
};

export function mergeSettings(stored) {
  if (!stored || typeof stored !== 'object') {
    return structuredClone(DEFAULT_SETTINGS);
  }
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    openai: {
      ...DEFAULT_SETTINGS.openai,
      ...(stored.openai || {})
    },
    deepl: {
      ...DEFAULT_SETTINGS.deepl,
      ...(stored.deepl || {})
    },
    alwaysTranslateDomains: Array.isArray(stored.alwaysTranslateDomains)
      ? stored.alwaysTranslateDomains
      : [],
    neverTranslateDomains: Array.isArray(stored.neverTranslateDomains)
      ? stored.neverTranslateDomains
      : []
  };
}
