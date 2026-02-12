# Changelog

This directory contains the complete commit history for the Drishti YOLO Annotation Tool project, organized by date. Each markdown file represents all commits made on that specific day.

## Quick Summary

**53 commits** across **16 days** of active development (Dec 22, 2025 - Feb 12, 2026)

📌 **[View Latest Commit Details](./LATEST.md)** - Selective image download for batch export (Feb 12, 2026)

**Key Achievements:**

- 🚀 Built complete annotation platform from scratch with modern tech stack
- 🎨 Implemented advanced annotation interface with undo/redo and keyboard shortcuts
- ☁️ Integrated cloud storage (Cloudflare R2) for scalable image management
- 📱 Added PWA support with mobile-responsive design for annotation on-the-go
- 🔍 Developed quality validation system with automatic scoring
- 🐳 Created Docker environments for development and production deployment
- ⚡ Optimized performance with GPU support, prefetching, and smart caching
- 👥 Built comprehensive role-based permission system (Super Admin, Data Admin, etc.)
- 📊 Added detailed analytics dashboards for annotator productivity tracking
- 🛠️ Enhanced with bulk operations, image flagging, and advanced filtering
- 📦 Server-side batch export with selective image download and YOLO format output
- 🗑️ Soft delete with trash management for batches and images

## Structure

Each changelog file follows this format:

- **Date**: The date when commits were made
- **Commits**: Number of commits for that day
- **Commit Details**: For each commit:
  - Title with type prefix (feat, fix, refactor, chore, etc.)
  - Commit hash
  - Author information
  - Detailed description
  - List of changed files with modification type (A=Added, M=Modified, D=Deleted)

## Available Changelogs

### 2026

- [February 12, 2026](./2026-02-12.md) - 1 commit
  - Selective image download with export scope selection (all, annotated, verified, filtered, selected)
- [February 11, 2026](./2026-02-11.md) - 1 commit
  - Server-only download mode with optional zip creation
- [February 10, 2026](./2026-02-10.md) - 1 commit
  - Analytics KPI cards respect selected time range
- [February 9, 2026](./2026-02-09.md) - 4 commits
  - Verification race condition fix, API timing middleware, analytics time range overhaul, URL filter persistence
- [February 6, 2026](./2026-02-06.md) - 4 commits
  - Server download functionality, soft delete with trash page, removed completed status, verification flow improvements
- [February 5, 2026](./2026-02-05.md) - 1 commit
  - Analytics dashboard, sidebar collapse, verified status preservation, nested box selection
- [February 4, 2026](./2026-02-04.md) - 3 commits
  - Enhanced annotation API with database indexes and debounced auto-save for better performance
  - Server-side image filtering with multiple criteria for better batch management
  - Annotator performance dashboard with detailed productivity metrics
- [February 3, 2026](./2026-02-03.md) - 1 commit
  - Fixed API endpoint routing and nginx configuration
- [February 2, 2026](./2026-02-02.md) - 4 commits
  - Environment-based API configuration for flexible deployment
  - Simplified API architecture by consolidating connection instances
  - Human-readable model file sizes and optimized image loading
  - Cloud storage download capabilities with automatic temp file management
- [January 30, 2026](./2026-01-30.md) - 8 commits
  - Landing page for unauthenticated visitors with smart routing
  - Updated branding with new Drishti logo and favicon
  - Optimized Docker container with lighter Python base image
  - GPU support with CUDA integration for faster AI inference
  - Direct connection for large file uploads bypassing proxy
  - Comprehensive technical documentation and expanded README
  - Enhanced image prefetching and cloud storage text uploads
  - Cloudflare R2 cloud storage integration for unlimited image storage
- [January 29, 2026](./2026-01-29.md) - 1 commit
  - Complete production deployment environment with Docker orchestration
- [January 28, 2026](./2026-01-28.md) - 1 commit
  - Development environment setup with Docker, PostgreSQL, Redis, and Celery
- [January 6, 2026](./2026-01-06.md) - 7 commits
  - Keyboard shortcuts for faster image navigation
  - Undo/redo functionality and overlapping annotation detection
  - Image preloading with caching and batch name editing
  - Complete annotation editing interface with class label changes
  - Bulk image reassignment for workload balancing
  - Image flagging system for quality control
  - Label visibility toggle and improved mobile touch controls
- [January 5, 2026](./2026-01-05.md) - 7 commits
  - Comprehensive API reference documentation for developers
  - Expanded README with features and troubleshooting
  - Data Admin permissions for user creation
  - Complete rewrite of annotation canvas for better performance
  - Quality validation with automatic scoring and QA statistics
  - Soft delete for images with recovery capability
  - Bulk image selection and deletion functionality

### 2025

- [December 24, 2025](./2025-12-24.md) - 2 commits
  - Fixed mobile responsive design issues
  - Super Admin role with enhanced permissions hierarchy
- [December 23, 2025](./2025-12-23.md) - 1 commit
  - Direct file upload support for zip archives and video files
- [December 22, 2025](./2025-12-22.md) - 6 commits
  - User password change functionality with security validation
  - Image deletion with confirmation dialogs
  - Preview server port configuration update
  - Enhanced layout styling and responsive mobile design
  - Progressive Web App (PWA) support with offline capabilities
  - Initial project release with complete annotation platform

## Total Statistics

- **Total Commits**: 52
- **Date Range**: December 22, 2025 - February 12, 2026
- **Authors**: shrirang-skylark
- **Total Days with Activity**: 16

## All Commits (Chronological)

### February 2026 (Latest)

1. **Selective image download** - Export scope selection (all, annotated, verified, filtered, selected) with dict-based filter refactor
2. **Server-only download mode** - Optional zip creation, server-only export for large batches
3. **Analytics time range on KPIs** - Overview stats cards respect selected time period
4. **URL filter persistence** - Filters carry forward between batch detail and annotation pages
5. **Analytics time range overhaul** - Custom date ranges, smart aggregation, optimized batch images API
6. **API timing middleware** - Request duration logging, structured logging config, nginx timing
7. **Verification race condition fix** - Prevent auto-save from overwriting verification status changes
8. **Soft delete with trash** - Batch and image soft delete, trash page with restore/permanent delete
9. **Server download** - Background export of images + YOLO annotations to server filesystem
10. **Verification flow cleanup** - Streamlined state management for verify-and-next workflow
11. **Remove completed status** - Simplified image status flow to end at verified
12. **Analytics dashboard** - Comprehensive charts, KPIs, and annotator performance tables

### February 2026 (Early)

13. **Enhanced annotation API** - Optimized with database indexes, atomic transactions, and debounced auto-save
14. **Server-side image filtering** - Implemented comprehensive filtering by status, assignment, annotations, classes, and quality
15. **Annotator performance stats** - Added detailed dashboard showing productivity metrics for each team member

### February 2026 (Start)

16. **API endpoint fix** - Resolved nginx and API routing configuration issues

### February 2026 (Start)

5. **Environment-based API config** - Made backend URL configurable via environment variables
6. **Simplified upload architecture** - Consolidated all API requests through single connection
7. **Model display enhancements** - Added human-readable file sizes and optimized image loading
8. **R2 storage downloads** - Enabled downloading from cloud storage with temp file cleanup

### January 2026 (Late)

9. **Landing page implementation** - Created homepage for unauthenticated users with smart routing
10. **Branding update** - New Drishti logo and favicon across the application
11. **Docker optimization** - Switched to lighter Python base image for better performance
12. **CUDA GPU support** - Integrated GPU acceleration for faster YOLO inference
13. **Direct upload connection** - Bypassed proxy for large file uploads
14. **Technical documentation** - Added comprehensive docs covering architecture and features
15. **Image prefetch improvements** - Enhanced caching with dimension storage and text uploads
16. **Cloudflare R2 integration** - Added cloud storage for unlimited image capacity

### January 2026 (Late/Mid)

17. **Production Docker setup** - Complete containerized production deployment configuration
18. **Development Docker environment** - Full dev setup with database, cache, and task queue

### January 2026 (Early)

19. **Keyboard navigation** - Arrow keys and PageUp/Down for faster image browsing
20. **Undo/redo system** - Full history tracking with Ctrl+Z/Y shortcuts
21. **Image preloading** - Background caching for instant navigation
22. **Annotation editing UI** - Complete interface for modifying existing annotations
23. **Image reassignment** - Bulk transfer of images between annotators
24. **Flagging system** - Mark problematic images with reasons for review
25. **Label toggle** - Show/hide annotation labels on canvas

### January 2026 (Start)

26. **API documentation** - Complete reference for all endpoints with examples
27. **README expansion** - Detailed features, setup, and troubleshooting guide
28. **Data Admin permissions** - Extended user creation rights to Data Admins
29. **Canvas rewrite** - Optimized rendering engine for smooth performance
30. **Quality validation** - Automatic scoring with blur and pixelation detection
31. **Soft delete** - Safe image deletion with recovery capability
32. **Bulk operations** - Select and delete multiple images at once

### December 2025 (Late)

33. **Mobile responsive fixes** - Resolved layout issues on smaller screens
34. **Super Admin role** - Added highest permission level with full system access

### December 2025 (Mid)

35. **Direct file uploads** - Support for zip and video file uploads

### December 2025 (Early)

36. **Password management** - User self-service password change functionality
37. **Image deletion** - Delete images with confirmation and file cleanup
38. **Port configuration** - Standardized preview server on port 3000
39. **Layout enhancements** - Improved fonts, scrollbars, and mobile layouts
40. **PWA implementation** - Offline support and mobile installation capability
41. **Initial release** - Complete annotation platform foundation

## Major Milestones

### December 2025

- Initial project setup and base application
- Mobile responsive design and PWA support
- User roles and permissions management
- Direct file upload functionality

### January 2026

- Annotation quality validation and QA statistics
- Image verification and flagging system
- Docker environment setup for development and production
- Cloudflare R2 storage integration
- Landing page implementation
- Enhanced documentation (API Reference and Technical docs)

### February 2026

- Server-side image filtering implementation
- Annotator progress and performance statistics
- API configuration improvements
- R2 storage enhancements
- Comprehensive analytics dashboard with flexible time ranges
- Server-side batch export with YOLO format output
- Soft delete with trash management for batches and images
- Selective image download (by status, filters, or manual selection)
- API performance monitoring with request timing middleware
- URL filter persistence across page navigation

## File Modification Types

- **A**: Added (new file)
- **M**: Modified (changed file)
- **D**: Deleted (removed file)

## Navigation Tips

- Files are named in `YYYY-MM-DD.md` format for easy sorting
- Each file contains complete information about all commits for that day
- Use your file explorer or IDE to search across all changelog files
- Git commit hashes are included for reference to the actual commits

---

_Last Updated: February 12, 2026_
