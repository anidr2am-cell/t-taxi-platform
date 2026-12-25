'use strict';

function driverNumber(id) {
  return /^[1-9][0-9]*$/.test(String(id)) ? 'D' + String(id).padStart(3, '0') : null;
}

module.exports = { driverNumber };
