const { ana } = require('./code-blocks/ana')
const { bruno } = require('./code-blocks/bruno')

module.exports = {
  order: 38,
  plan: [['ana', 'bruno']],
  timeout: 540000,
  speech: false,
  roles: { ana, bruno }
}
