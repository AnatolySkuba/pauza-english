import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from './views/HomeView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/session/:mode', component: () => import('./views/SessionView.vue') },
    { path: '/listen', component: () => import('./views/ListenView.vue') },
    { path: '/progress', component: () => import('./views/ProgressView.vue') },
    { path: '/units', component: () => import('./views/UnitsView.vue') },
    { path: '/unit/:id', component: () => import('./views/UnitView.vue') },
    { path: '/settings', component: () => import('./views/SettingsView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
