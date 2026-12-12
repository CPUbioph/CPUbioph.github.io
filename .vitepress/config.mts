import { defineConfig } from 'vitepress'

// https://vitepress.dev/reference/site-config
export default defineConfig({
  lang: 'zh-CN',
  title: "Learn in CPU",
  description: "中国药科大学生物制药学习资源平台",
  base: '/',
  srcExclude: ['chat-worker/**'],
  themeConfig: {
    logo: {
      light: '/brand/biopharmacy.png',
      dark: '/brand/biopharmacy-white.png',
      alt: '生物药物学院',
    },
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索', buttonAriaLabel: '搜索站内资料' },
          modal: {
            displayDetails: '显示详情',
            resetButtonTitle: '清空搜索',
            backButtonTitle: '返回',
            noResultsText: '未找到相关资料',
            footer: { selectText: '选择', navigateText: '切换', closeText: '关闭' },
          },
        },
      },
    },
    nav: [
      { text: '首页', link: '/' },
      { text: '课程资料', link: '/courses/' },
      { text: '科研工具', link: '/tools/' },
      { text: '资源推荐', link: '/resources/' },
      { text: '关于本站', link: '/about/' }
    ],
  }
})
