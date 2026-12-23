const fs = require('fs');
const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const CssMinimizerPlugin = require('css-minimizer-webpack-plugin');

// Charger client/.env (sans écraser les variables déjà définies, ex. sur Vercel)
const envFile = path.resolve(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const match = line.match(/^\s*([\w.]+)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

// Copier public/ (images, vidéos, favicon...) dans dist/ au build, sauf index.html
class CopyPublicPlugin {
  apply(compiler) {
    compiler.hooks.afterEmit.tap('CopyPublicPlugin', () => {
      const from = path.resolve(__dirname, 'public');
      const to = compiler.options.output.path;
      fs.cpSync(from, to, {
        recursive: true,
        filter: (src) => path.basename(src) !== 'index.html',
      });
    });
  }
}

module.exports = (env, argv) => {
  const isProduction = argv.mode === 'production';

  return {
    entry: './src/index.js',
    output: {
      path: path.resolve(__dirname, 'dist'),
      // Production : fichiers à empreinte dans static/, gardés un an par les navigateurs (vercel.json) :
      // leur nom change dès que leur contenu change
      filename: isProduction ? 'static/[name].[contenthash].js' : 'bundle.js',
      chunkFilename: isProduction ? 'static/[name].[contenthash].js' : '[name].js',
      assetModuleFilename: 'static/[hash][ext]',
      publicPath: '/',
      clean: true,
    },
    mode: isProduction ? 'production' : 'development',
    module: {
      rules: [
        {
          test: /\.jsx?$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              presets: ['@babel/preset-env', '@babel/preset-react']
            }
          }
        },
        {
          test: /\.css$/,
          use: [
            // Production : CSS dans des fichiers à part (téléchargés en parallèle, mis en cache, minifiés)
            isProduction ? MiniCssExtractPlugin.loader : 'style-loader',
            {
              loader: 'css-loader',
              // Les adresses « /images/… » pointent vers public/ (copié tel quel) : ne pas les embarquer
              options: { url: { filter: (url) => !url.startsWith('/') } },
            },
          ]
        },
        {
          test: /\.(png|svg|jpg|jpeg|gif|mp4)$/i,
          type: 'asset/resource'
        }
      ]
    },
    resolve: {
      alias: {
        // React Router n'annonce que sa version de développement (messages d'aide en plus) :
        // en production, sa version allégée
        ...(isProduction ? { 'react-router$': path.resolve(__dirname, 'node_modules/react-router/dist/production/index.mjs') } : {}),
      },
    },
    optimization: {
      minimizer: ['...', new CssMinimizerPlugin()],
      // Le code de démarrage de webpack à part : une mise à jour du site ne change plus les autres fichiers
      runtimeChunk: 'single',
      splitChunks: {
        cacheGroups: {
          // React et le routeur changent rarement : un fichier gardé en cache d'une version du site à l'autre
          react: {
            test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
            name: 'react',
            chunks: 'all',
            priority: 20,
          },
        },
      },
    },
    plugins: [
      ...(isProduction ? [new MiniCssExtractPlugin({ filename: 'static/[name].[contenthash].css', chunkFilename: 'static/[name].[contenthash].css' })] : []),
      new HtmlWebpackPlugin({
        template: './public/index.html',
        // Adresse publique du site (aperçus WhatsApp / Facebook de la page d'accueil) : SITE_URL,
        // sinon l'adresse de production fournie par Vercel au build ; vide en local
        siteUrl: (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, ''),
      }),
      new webpack.DefinePlugin({
        'process.env.REACT_APP_API_URL': JSON.stringify(process.env.REACT_APP_API_URL || ''),
      }),
      ...(isProduction ? [new CopyPublicPlugin()] : []),
    ],
    devServer: {
      port: Number(process.env.PORT) || 3001,
      historyApiFallback: true,
      open: true
    }
  };
};
