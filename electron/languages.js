const fs = require('fs')
const path = require('path')

const FOLDER = path.join(__dirname, '..', 'renderer', 'js', 'i18n')

module.exports = ['en', ...fs.readdirSync(FOLDER).map((name) => path.basename(name, '.js'))]
