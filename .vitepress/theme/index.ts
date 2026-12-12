import { h } from 'vue'
import DefaultTheme from 'vitepress/theme'
import ChatAssistant from './ChatAssistant.vue'
import './navigation.css'

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, {
    'layout-bottom': () => h(ChatAssistant),
  }),
}
