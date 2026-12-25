export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        cyber: {
          bg: '#050816',
          panel: '#0b1128',
          cyan: '#00f0ff',
          magenta: '#ff2bd6',
          gold: '#ffd166'
        }
      },
      animation: {
        'pulse-fast': 'pulse 1.1s cubic-bezier(0.4, 0, 0.6, 1) infinite'
      }
    }
  },
  plugins: []
};
