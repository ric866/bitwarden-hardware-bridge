const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');
const cp = require('child_process');

let gitCommit = 'unknown';
try {
  gitCommit = cp.execSync('git rev-parse --short HEAD', { cwd: __dirname }).toString().trim();
} catch (e) {
  console.warn('Failed to get git commit:', e.message);
}

module.exports = {
  entry: {
    app: './src/app.ts'
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: 'ts-loader',
        exclude: /node_modules/
      }
    ]
  },
  resolve: {
    extensions: ['.ts', '.js']
  },
  output: {
    filename: '[name].js',
    path: path.resolve(__dirname, 'dist'),
    clean: true
  },
  devServer: {
    static: {
      directory: path.join(__dirname, 'dist'),
    },
    compress: true,
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: 'all',
    proxy: [
      {
        context: ['/proxy'],
        target: 'http://placeholder',
        secure: false,
        changeOrigin: true,
        router: function(req) {
          return req.headers['x-proxy-target'] || 'https://localhost:8080';
        },
        pathRewrite: { '^/proxy': '' },
        onProxyReq: (proxyReq, req) => {
          if (req.headers['x-proxy-origin']) {
            proxyReq.setHeader('Origin', req.headers['x-proxy-origin']);
          }
        }
      }
    ]
  },
  plugins: [
    new CopyPlugin({
      patterns: [
        { 
          from: 'src/index.html', 
          to: '.',
          transform(content) {
            return content.toString().replace(
              '__GIT_COMMIT__',
              gitCommit
            );
          }
        },
        { from: 'src/app.css', to: '.' },
        { from: 'src/manifest.json', to: '.' },
        { from: 'src/sw.js', to: '.' }
      ]
    })
  ]
};
