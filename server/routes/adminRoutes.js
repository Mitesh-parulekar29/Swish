const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { authorize } = authMiddleware;
const {
  listUsers,
  provisionAdmin,
  verifyUser,
  updateUserRole,
  suspendUser,
  listReports,
  reviewReport,
  listCampusMembers,
  addCampusMember,
  removeCampusMember,
} = require('../controllers/adminController');

const router = express.Router();

// Every /api/admin endpoint requires a verified, authenticated administrator.
router.use(authMiddleware, authorize('admin'));

router.get('/users', listUsers);
router.post('/users/admin', provisionAdmin);
router.patch('/users/:id/verify', verifyUser);
router.patch('/users/:id/role', updateUserRole);
router.patch('/users/:id/suspend', suspendUser);

router.get('/reports', listReports);
router.patch('/reports/:id', reviewReport);

router.get('/campus-members', listCampusMembers);
router.post('/campus-members', addCampusMember);
router.delete('/campus-members/:id', removeCampusMember);

module.exports = router;
